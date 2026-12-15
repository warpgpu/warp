-- Warp schema. Applied in order by scripts/migrate.ts; every statement is safe to run twice.
-- Money columns are micro-dollars (1 USD = 1,000,000) in bigint.

CREATE TABLE IF NOT EXISTS accounts (
  wallet        text PRIMARY KEY,              -- base58 Solana address
  balance_micro bigint NOT NULL DEFAULT 0 CHECK (balance_micro >= 0),
  test_credit   boolean NOT NULL DEFAULT false, -- dry mode: credit that is not real money
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Every change to a balance, with the reason. ref is unique so the same
-- payment or charge can never be written twice.
CREATE TABLE IF NOT EXISTS ledger (
  id          bigserial PRIMARY KEY,
  wallet      text NOT NULL REFERENCES accounts(wallet),
  delta_micro bigint NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('topup', 'charge', 'grant', 'adjust')),
  ref         text NOT NULL UNIQUE,
  note        text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_wallet_at ON ledger (wallet, at DESC);

-- Sign-In With Solana: one-time nonces, then sessions.
CREATE TABLE IF NOT EXISTS nonces (
  nonce      text PRIMARY KEY,
  wallet     text NOT NULL,
  issued_at  timestamptz NOT NULL DEFAULT now(),
  used_at    timestamptz
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,                 -- sha256 of the cookie value
  wallet     text NOT NULL REFERENCES accounts(wallet),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS api_keys (
  key_hash   text PRIMARY KEY,                 -- sha256 of the key
  wallet     text NOT NULL REFERENCES accounts(wallet),
  label      text NOT NULL,
  prefix     text NOT NULL,                    -- first characters, shown in the account page
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

-- A top-up order. The reference is a fresh public key added to the transfer,
-- so the transaction can be found on chain without trusting the client.
CREATE TABLE IF NOT EXISTS topups (
  id           text PRIMARY KEY,
  wallet       text NOT NULL REFERENCES accounts(wallet),
  reference    text NOT NULL UNIQUE,
  token        text NOT NULL CHECK (token IN ('SOL', 'USDC')),
  amount_atoms bigint NOT NULL CHECK (amount_atoms > 0), -- lamports or USDC base units
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'credited', 'expired')),
  signature    text UNIQUE,
  credit_micro bigint,
  sol_usd      numeric,                        -- SOL price used, for SOL top-ups
  created_at   timestamptz NOT NULL DEFAULT now(),
  credited_at  timestamptz
);

CREATE TABLE IF NOT EXISTS machines (
  id              text PRIMARY KEY,
  wallet          text NOT NULL REFERENCES accounts(wallet),
  gpu_model       text NOT NULL,                -- Akash model id, e.g. a100
  gpu_ram         text,                         -- e.g. 80Gi
  setup           text NOT NULL,
  status          text NOT NULL CHECK (status IN ('starting', 'running', 'stopped', 'failed')),
  dry             boolean NOT NULL DEFAULT false,
  micro_per_hour  bigint NOT NULL CHECK (micro_per_hour > 0), -- the renter's price, fixed at start
  list_micro_per_hour bigint NOT NULL,          -- the Akash list price at start
  cap_seconds     integer,                      -- auto-stop after this long
  cap_micro       bigint,                       -- auto-stop after this spend
  spent_micro     bigint NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  ready_at        timestamptz,                  -- billing starts here
  stopped_at      timestamptz,
  url             text,
  access          text,
  note            text,
  share_code      text UNIQUE,
  akash           jsonb,                        -- launch state: dseq, provider, stage
  akash_closed    boolean NOT NULL DEFAULT false,
  lock_until      timestamptz
);
CREATE INDEX IF NOT EXISTS machines_wallet ON machines (wallet, created_at DESC);
CREATE INDEX IF NOT EXISTS machines_live ON machines (status) WHERE status IN ('starting', 'running');

-- Hourly price history per card, from the Akash feed.
CREATE TABLE IF NOT EXISTS price_points (
  gpu_key     text NOT NULL,                    -- model/ram, e.g. a100/80Gi
  at          timestamptz NOT NULL,
  list_micro  bigint NOT NULL,
  available   integer NOT NULL,
  total       integer NOT NULL,
  PRIMARY KEY (gpu_key, at)
);

-- Rent when the price drops (limit order), or just tell me (alert).
CREATE TABLE IF NOT EXISTS orders (
  id            text PRIMARY KEY,
  wallet        text NOT NULL REFERENCES accounts(wallet),
  kind          text NOT NULL CHECK (kind IN ('limit', 'alert')),
  gpu_key       text NOT NULL,
  max_micro_per_hour bigint NOT NULL,          -- the renter's price they will pay
  setup         text,
  cap_seconds   integer,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled', 'expired')),
  expires_at    timestamptz NOT NULL,
  machine_id    text,
  webhook       text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  filled_at     timestamptz
);

CREATE TABLE IF NOT EXISTS setups_saved (
  id         text PRIMARY KEY,
  wallet     text NOT NULL REFERENCES accounts(wallet),
  name       text NOT NULL,
  gpu_key    text NOT NULL,
  setup      text NOT NULL,
  cap_seconds integer,
  image      text,
  port       integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Simple named locks for jobs that must not overlap (the sweep, Akash transactions).
CREATE TABLE IF NOT EXISTS locks (
  name       text PRIMARY KEY,
  until      timestamptz NOT NULL
);
