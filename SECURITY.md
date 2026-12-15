# Security

## Report a problem

Open a private report through GitHub: **Security > Report a vulnerability** on this repository.
Please don't open a public issue for anything that could move money or expose a machine.
We answer within 48 hours.

## What holds money, and how

| Piece | What it holds | Who controls it |
|---|---|---|
| Treasury wallet (Solana) | Top-ups in SOL and USDC | Its key is offline. The server only knows its public address and never signs with it. |
| Akash wallet | ACT used as rental deposits | The server holds this mnemonic, because it places and closes rentals. It holds only working float. |
| Credit ledger (Postgres) | Each account's balance, in micro-dollars | Server. Every change is a ledger row with a unique reference. |

## Rules the code keeps

- A top-up is credited only after the server finds a **confirmed** transaction that carries the order's reference key,
  was signed by the signed-in wallet, and raised the treasury's SOL balance or USDC balance (correct mint) by at least
  the order amount. The order, the signature and the ledger reference are each unique, so a payment counts once.
- The browser simulates every top-up transaction against mainnet before the wallet is asked to sign.
- The server never holds a user's key. Sign-in is one signed message with a single-use nonce that expires in 10 minutes.
- Billing starts when the machine answers, and is recomputed from scratch each time (owed since ready, minus taken),
  so repeated or concurrent billing can't charge twice.
- A machine that never starts costs nothing.

## Out of scope

Bugs in Akash providers, in wallets or in Solana itself. Social engineering. Denial of service by volume.
