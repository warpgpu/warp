import postgres from "postgres";
import { migrate, type Sql } from "@/lib/db";
import { randomBytes } from "node:crypto";

/** A clean, private schema for one test file, so files can run in parallel. */
export async function testDb(): Promise<Sql> {
  const url = process.env.TEST_DATABASE_URL ?? "postgres://warp@localhost:54329/warp_test";
  const schema = `t_${randomBytes(4).toString("hex")}`;
  const admin = postgres(url, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE SCHEMA ${schema}`);
  await admin.end();
  const sql = postgres(url, {
    max: 5,
    types: { bigint: postgres.BigInt },
    connection: { search_path: schema },
    onnotice: () => {},
  }) as unknown as Sql;
  await migrate(sql);
  return sql;
}
