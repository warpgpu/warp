import postgres from "postgres";
import { readFileSync } from "node:fs";
import path from "node:path";

export type Sql = postgres.Sql<Record<string, unknown>>;
export type Tx = postgres.TransactionSql<Record<string, unknown>>;

let shared: Sql | null = null;

/** One pool per server process. bigint columns come back as bigint. */
export function db(url = process.env.DATABASE_URL): Sql {
  if (shared) return shared;
  if (!url) throw new Error("DATABASE_URL is not set.");
  shared = connect(url);
  return shared;
}

export function connect(url: string): Sql {
  return postgres(url, {
    max: 10,
    idle_timeout: 30,
    types: { bigint: postgres.BigInt },
    onnotice: () => {},
  }) as unknown as Sql;
}

/** Applies db/schema.sql. Every statement in it is idempotent. */
export async function migrate(sql: Sql): Promise<void> {
  const file = path.join(process.cwd(), "db", "schema.sql");
  await sql.unsafe(readFileSync(file, "utf8"));
}

/** Takes a named lock for `seconds`. Returns false when someone else holds it. */
export async function tryLock(sql: Sql, name: string, seconds: number): Promise<boolean> {
  const rows = await sql`
    INSERT INTO locks (name, until) VALUES (${name}, now() + make_interval(secs => ${seconds}))
    ON CONFLICT (name) DO UPDATE SET until = EXCLUDED.until WHERE locks.until < now()
    RETURNING name`;
  return rows.length === 1;
}

export async function unlock(sql: Sql, name: string): Promise<void> {
  await sql`DELETE FROM locks WHERE name = ${name}`;
}
