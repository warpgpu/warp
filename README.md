<p align="center"><img src="public/banner.png" alt="Warp: rent a real GPU from your Solana wallet, billed by the second" width="100%"></p>

# Warp

Warp rents real GPUs to anyone with a Solana wallet. You sign in with one signed message, top up with SOL or USDC,
pick a card and a setup, and a Jupyter notebook (or a Linux desktop, ComfyUI, Open WebUI, a bare Ubuntu box over SSH,
or your own Docker image) opens with the GPU attached. You pay for each second it runs, from the moment it answers.
When you stop it, the credit you didn't spend stays on your account. The GPUs come from independent providers on the
[Akash Network](https://akash.network); Warp's price is the Akash list price plus 25%.

**Live:** https://warp.2-24-46-80.sslip.io · **X:** [@warpgpu](https://x.com/warpgpu) · **Status:** [/status](https://warp.2-24-46-80.sslip.io/status)

## What it does today

| Feature | Where to check it |
|---|---|
| Live GPU market from Akash, with free counts, 7-day price history and each card's start record | [/market](https://warp.2-24-46-80.sslip.io/market) |
| Rent box with the cost before you commit: card, setup, time, per-second price | [home](https://warp.2-24-46-80.sslip.io) |
| Sign-In With Solana (Phantom, Solflare, Backpack). No email. | Connect wallet |
| Top-up with SOL or USDC, found on chain by a reference key and credited once | /account |
| Billing to the second, a sweep every 60 s, auto-stop by time or spend | /m/&lt;id&gt; |
| Free cancel when a machine isn't running within 3 minutes | /m/&lt;id&gt; |
| Compare cards, job estimates (images, audio hours, tokens, fine-tune steps) | [/compare](https://warp.2-24-46-80.sslip.io/compare) |
| Limit orders (rent when the price drops) and price alerts with webhooks | /orders |
| Saved setups, share links that end when the machine stops | /account |
| Spend totals and CSV export of rentals and ledger | /account |
| Public live board and status page | [/live](https://warp.2-24-46-80.sslip.io/live), [/status](https://warp.2-24-46-80.sslip.io/status) |
| REST API with API keys, and an MCP server with 10 tools for agents | [/docs](https://warp.2-24-46-80.sslip.io/docs), [/agents](https://warp.2-24-46-80.sslip.io/agents) |
| Six languages: English, Español, Português, Français, 中文, Русский | footer |

**Mode today:** `dry`. New wallets get $5 of test credit and machines are a billing clock with no GPU behind them.
Real rentals open after the live money test (see [ROADMAP.md](ROADMAP.md)).

## How it works

```mermaid
flowchart LR
  W[Your wallet] -- signs one message --> S[Warp server]
  W -- SOL or USDC + reference key --> T[(Treasury wallet)]
  S -- finds the confirmed transfer by reference,<br/>checks amount, mint, receiver --> L[(Credit ledger<br/>micro-dollars)]
  S -- deployment + ACT deposit --> A[Akash Network]
  A -- cheapest bid, lease --> P[GPU provider]
  P -- Jupyter URL --> W
  C[Sweep every 60 s] -- bills each running machine to the second,<br/>stops it at a limit --> L
  S -- close deployment, unused deposit returns --> A
```

1. **Sign in.** The server issues a one-time nonce; your wallet signs a Sign-In With Solana message; the server checks
   the ed25519 signature against the message it built itself.
2. **Top up.** The server makes an order with a fresh reference public key. Your browser builds the transfer, simulates
   it against mainnet, then your wallet signs it. The server finds the transaction by the reference, checks that your
   wallet signed it and that the treasury's SOL or USDC balance rose by at least the amount, and credits it once.
   SOL is valued at the SOL/USD price when the block landed (Pyth on Solana, else the Coinbase one-minute candle).
3. **Rent.** Warp places an Akash deployment with a price ceiling and a deposit in ACT, takes the cheapest bid, sends
   the setup to the provider, and waits until the port answers. Billing starts then.
4. **Stop.** The machine is billed to that second and the Akash deployment is closed; the unused deposit goes back to
   the Akash wallet. Your unused credit stays on your account.

## Addresses

| What | Address |
|---|---|
| Treasury (receives top-ups; key is offline) | to be set |
| Akash wallet (pays providers in ACT) | `akash16n7dzese6a88nke55sljed9yvydkc8kst54x5f` |
| $WARP contract | not launched yet |

## Run it yourself

```bash
git clone https://github.com/warpgpu/warp && cd warp
npm install
cp .env.example .env        # LAUNCH_MODE=dry needs no keys
npm run migrate             # Postgres 16; DATABASE_URL in .env
npm run dev                 # http://localhost:3210
npm test                    # billing, sign-in, payment check, sweep, orders, MCP
```

Production runs as three containers (web, Postgres, sweep cron) behind Caddy: see [ops/](ops/).

## Settings

| Name | What it does | Default |
|---|---|---|
| `LAUNCH_MODE` | `off`, `dry` (billing clock, test credit) or `live` | `dry` |
| `SITE_URL` | Public URL; also the sign-in domain | `http://localhost:3210` |
| `DATABASE_URL` | Postgres connection | |
| `SOLANA_RPC` | Server-side RPC for finding payments | mainnet-beta |
| `NEXT_PUBLIC_SOLANA_RPC` | Browser RPC; empty uses this server's `/api/rpc` relay | empty |
| `TREASURY_WALLET` | Receives top-ups (public address only) | |
| `USDC_MINT` | USDC mint | `EPjF…Dt1v` |
| `WARP_MINT`, `WARP_HOLDER_MIN_ATOMS` | $WARP mint and the balance that counts as a holder | empty |
| `MIN_TOPUP_USD`, `MAX_TOPUP_USD` | Top-up limits | 1, 500 |
| `DRY_GRANT_USD` | Test credit per wallet in dry mode | 5 |
| `AKASH_MNEMONIC` | Akash wallet that places and closes rentals | |
| `LIVE_WALLETS` | Wallets allowed real rentals while in dry mode | empty |
| `MAX_LIVE_PER_WALLET` | Machines one wallet can run at once | 3 |
| `SWEEP_SECRET` | Shared with the cron container | |

## API

All routes are JSON. Auth is the session cookie or `Authorization: Bearer warp_…` (make a key on /account).
Money is in micro-dollars (1 USD = 1,000,000) as strings. Full reference: [/docs](https://warp.2-24-46-80.sslip.io/docs).

| Method | Path | What it does |
|---|---|---|
| GET | `/api/gpus` | Every card: price per hour and second, free count, start record |
| GET | `/api/gpus/history?key=a100/80Gi&days=7` | Hourly price points |
| GET | `/api/estimate?card=&job=&amount=` | Time and cost of a job on a card |
| POST | `/api/auth/nonce`, `/api/auth/verify` | Sign-In With Solana |
| GET | `/api/account` | Balance, spend, machines, top-ups |
| POST | `/api/topups` · GET `/api/topups/:id` | Start a top-up · check and credit it |
| GET, POST | `/api/machines` | List · rent (`card`, `setup`, `capMinutes`, `capUsd`) |
| GET | `/api/machines/:id` | Status, URL, spend so far |
| POST | `/api/machines/:id/stop` | Stop and keep the rest of the credit |
| GET, POST, DELETE | `/api/orders`, `/api/orders/:id`, `/api/orders/:id/extend` | Limit orders and alerts |
| GET | `/api/export?kind=rentals\|ledger` | CSV |
| GET, POST, DELETE | `/api/keys`, `/api/setups` | API keys, saved setups |
| GET | `/api/live`, `/api/status` | Public board, health |
| POST | `/api/mcp` | MCP over HTTP for remote agents |

MCP tools: `list_gpus`, `estimate_job`, `get_account`, `rent_gpu`, `check_machine`, `stop_machine`,
`place_limit_order`, `list_orders`, `cancel_order`, `extend_limit`. See [examples/](examples/).

## Project files

[ROADMAP.md](ROADMAP.md) · [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [LICENSE](LICENSE) (MIT)
