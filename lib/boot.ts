import { db, migrate } from "@/lib/db";

export async function applySchemaOnBoot() {
  if (!process.env.DATABASE_URL) return;
  await migrate(db());
  console.log("schema ok");
}
