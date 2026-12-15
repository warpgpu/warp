// Runs once when the server starts: applies the schema (idempotent).
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { applySchemaOnBoot } = await import("./lib/boot");
    await applySchemaOnBoot();
  }
}
