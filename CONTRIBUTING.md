# Contributing

Thanks for looking. Warp is small on purpose, and every change goes through a pull request.

## Set up

```bash
git clone https://github.com/warpgpu/warp && cd warp
npm install
cp .env.example .env            # LAUNCH_MODE=dry needs no wallet keys
# Postgres 16 on localhost; then:
npm run migrate
npm run dev                     # http://localhost:3210
```

## Before a pull request

```bash
npm run typecheck
npm test                        # needs TEST_DATABASE_URL or a local Postgres on :54329
```

- One change per pull request, with a plain description of what a user sees differently.
- Anything that touches `lib/pay`, `lib/billing` or `lib/machines.ts` needs a test that fails without the change.
- Keep money in micro-dollars as `bigint`. No floats on the money path.
- Add the change to `/changelog` (`app/changelog/entries.ts`) in the same pull request.

## Commits

Small commits with real messages. Commits must be signed.
