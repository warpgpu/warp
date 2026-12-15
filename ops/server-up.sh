#!/usr/bin/env bash
# Runs on the server (ops/deploy.sh calls it). Idempotent. Touches only the warp project, its network,
# /opt/caddy-sites/warp.caddy and the front Caddy's membership of warp-front.
set -euo pipefail
BASE=/opt/warp; STATE=$BASE/state; ENV=$BASE/.env
FRONT=career-workspace-prod-caddy-1
SITE=/opt/caddy-sites/warp.caddy
NET=warp-front; CADDY_IP=172.31.110.2
C=(docker compose -p warp -f "$BASE/ops/docker-compose.yml")

# 1. Database password, made once and kept on the server.
if [ ! -s "$STATE/pg_password" ]; then umask 077; head -c 24 /dev/urandom | base64 | tr -d '/+=' > "$STATE/pg_password"; fi
chmod 644 "$STATE/pg_password" # read by the postgres container user

# 2. env: the sent names plus DATABASE_URL built here.
if [ -f "$BASE/.env.new" ]; then
  umask 077
  { cat "$BASE/.env.new"; echo "DATABASE_URL=postgres://warp:$(cat "$STATE/pg_password")@172.31.110.12:5432/warp"; } > "$ENV"
  rm -f "$BASE/.env.new"
fi
chmod 600 "$ENV"
echo "env names: $(grep -v '^#' "$ENV" | grep = | cut -d= -f1 | tr '\n' ' ')"

# 3. image and stack
echo "== build warp-web"
DOCKER_BUILDKIT=0 docker build -q --memory 1024m -t warp-web:latest "$BASE/web-bundle" > /dev/null
"${C[@]}" up -d --force-recreate web cron
"${C[@]}" up -d db

# 4. Front Caddy
if ! docker inspect "$FRONT" --format '{{json .NetworkSettings.Networks}}' | grep -q "\"$NET\""; then
  docker network connect --ip "$CADDY_IP" "$NET" "$FRONT"
  echo "caddy: joined $NET"
fi
if ! cmp -s "$BASE/ops/warp.caddy" "$SITE"; then
  [ -f "$SITE" ] && cp "$SITE" "$STATE/warp.caddy.prev"
  cp "$BASE/ops/warp.caddy" "$SITE"
  if docker exec "$FRONT" caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > "$STATE/caddy-validate.log" 2>&1; then
    docker exec "$FRONT" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
    echo "caddy: reloaded"
  else
    tail -n 20 "$STATE/caddy-validate.log" >&2
    if [ -f "$STATE/warp.caddy.prev" ]; then cp "$STATE/warp.caddy.prev" "$SITE"; else rm -f "$SITE"; fi
    echo "error: caddy validate failed, site file restored" >&2; exit 1
  fi
fi

# 5. health
for i in $(seq 1 40); do
  if docker exec warp-web-1 node -e "fetch('http://127.0.0.1:3000/api/status').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" 2>/dev/null; then echo "ok web"; "${C[@]}" ps; exit 0; fi
  sleep 3
done
echo "error: web is not healthy (docker compose -p warp logs web)" >&2; exit 1
