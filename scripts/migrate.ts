import { connect, migrate } from "../lib/db";

const sql = connect(process.env.DATABASE_URL ?? "postgres://warp@localhost:54329/warp");
await migrate(sql);
await sql.end();
console.log("schema applied");
