#!/usr/bin/env bash
# (Re)deploy Warp to the shared VPS. Run from the laptop:  bash ops/deploy.sh
#  1. Builds the Next.js standalone bundle locally (the server is too small to build).
#  2. Sends the server env from .env.production (values never printed).
#  3. rsyncs the bundle and ops/ to /opt/warp and runs ops/server-up.sh there.
# Touches only /opt/warp, the compose project `warp` and /opt/caddy-sites/warp.caddy.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
HOST="${WARP_HOST:-root@2.24.46.80}"
KEY="${WARP_SSH_KEY:-$HOME/.ssh/id_ed25519}"
SSH=(ssh -o IdentitiesOnly=yes -i "$KEY" "$HOST")
RSH="ssh -o IdentitiesOnly=yes -i $KEY"
BUNDLE="$ROOT/.deploy/bundle"
cd "$ROOT"
[ -f .env.production ] || { echo "error: .env.production is missing (copy .env.example)" >&2; exit 1; }

if [ "${SKIP_BUILD:-0}" != 1 ]; then
  echo "== build"
  rm -rf .next-deploy
  (while IFS= read -r line; do export "$line"; done < <(grep -E "^(NEXT_PUBLIC_[A-Z_]*|SITE_URL)=" .env.production); NEXT_DIST_DIR=.next-deploy NEXT_TELEMETRY_DISABLED=1 npx next build)
  rm -rf "$BUNDLE"; mkdir -p "$BUNDLE/app"
  cp -R .next-deploy/standalone/. "$BUNDLE/app/"
  mkdir -p "$BUNDLE/app/.next-deploy" && cp -R .next-deploy/static "$BUNDLE/app/.next-deploy/static"
  [ -d public ] && cp -R public "$BUNDLE/app/public"
  mkdir -p "$BUNDLE/app/db" && cp db/schema.sql "$BUNDLE/app/db/"
  rm -rf "$BUNDLE"/app/node_modules/@next/swc-darwin-* "$BUNDLE"/app/node_modules/@img/sharp-darwin-* "$BUNDLE"/app/node_modules/@img/sharp-libvips-darwin-*
  find "$BUNDLE" -name '.env*' -type f -delete
  cp ops/Dockerfile.web "$BUNDLE/Dockerfile"
fi

echo "== env"
"${SSH[@]}" 'mkdir -p /opt/warp/state /opt/warp/ops /opt/warp/web-bundle && chmod 700 /opt/warp /opt/warp/state'
grep -E '^[A-Z_]+=' .env.production | grep -v -E '^(DATABASE_URL)=' | "${SSH[@]}" 'umask 077; cat > /opt/warp/.env.new'
echo "env: sent $(grep -cE '^[A-Z_]+=' .env.production) names (values not shown)"

echo "== rsync"
rsync -az --delete -e "$RSH" ops/ "$HOST:/opt/warp/ops/"
rsync -az --delete -e "$RSH" "$BUNDLE/" "$HOST:/opt/warp/web-bundle/"
"${SSH[@]}" 'bash /opt/warp/ops/server-up.sh'
