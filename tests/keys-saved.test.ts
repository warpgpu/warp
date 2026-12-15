import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/lib/db";
import { walletForApiKey } from "@/lib/auth/siws";
import { listKeys, newKey, revokeKey, MAX_KEYS } from "@/lib/keys";
import { deleteSaved, listSaved, saveSetup } from "@/lib/saved";
import { newWallet } from "./fixtures";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

describe("API keys", () => {
  it("creates a key that works, lists only its prefix, and revokes it", async () => {
    const w = await newWallet(sql);
    const k = await newKey(sql, w, "  my agent  ");
    expect(k.key).toMatch(/^warp_/);
    expect(k.label).toBe("my agent");
    expect(await walletForApiKey(sql, k.key)).toBe(w);
    const list = await listKeys(sql, w);
    expect(list).toEqual([expect.objectContaining({ prefix: k.prefix, label: "my agent" })]);
    expect(JSON.stringify(list)).not.toContain(k.key);
    const other = await newWallet(sql);
    await expect(revokeKey(sql, other, k.prefix)).rejects.toThrow(/No live key/);
    await revokeKey(sql, w, k.prefix);
    expect(await walletForApiKey(sql, k.key)).toBeNull();
    expect(await listKeys(sql, w)).toHaveLength(0);
  });

  it("caps live keys per wallet", async () => {
    const w = await newWallet(sql);
    for (let i = 0; i < MAX_KEYS; i++) await newKey(sql, w, `k${i}`);
    await expect(newKey(sql, w, "one more")).rejects.toThrow(/Delete one first/);
  });
});

describe("saved setups", () => {
  it("saves, lists and deletes, for the owner only", async () => {
    const w = await newWallet(sql);
    const s = await saveSetup(sql, w, { name: "Quick notebook", card: "a100/80Gi", setup: "jupyter", capMinutes: 30 });
    expect(s).toMatchObject({ name: "Quick notebook", gpu_key: "a100/80Gi", cap_seconds: 1800, image: null });
    const c = await saveSetup(sql, w, { name: "Mine", card: "rtx4090/24Gi", setup: "custom", image: "ghcr.io/me/app:1", port: 8000 });
    expect(c).toMatchObject({ image: "ghcr.io/me/app:1", port: 8000 });
    expect(await listSaved(sql, w)).toHaveLength(2);
    const other = await newWallet(sql);
    await expect(deleteSaved(sql, other, s.id)).rejects.toThrow(/No saved setup/);
    await deleteSaved(sql, w, s.id);
    expect((await listSaved(sql, w)).map((x) => x.id)).toEqual([c.id]);
  });

  it("refuses bad input with plain messages", async () => {
    const w = await newWallet(sql);
    await expect(saveSetup(sql, w, { name: "", card: "a100/80Gi", setup: "jupyter" })).rejects.toThrow(/name/);
    await expect(saveSetup(sql, w, { name: "x", card: "a100", setup: "jupyter" })).rejects.toThrow(/Pick a card/);
    await expect(saveSetup(sql, w, { name: "x", card: "a100/80Gi", setup: "ssh" })).rejects.toThrow(/Pick a setup/);
    await expect(saveSetup(sql, w, { name: "x", card: "a100/80Gi", setup: "custom", image: "Bad Image", port: 80 })).rejects.toThrow(/image/);
    await expect(saveSetup(sql, w, { name: "x", card: "a100/80Gi", setup: "jupyter", capMinutes: 0 })).rejects.toThrow(/time limit/);
  });
});
