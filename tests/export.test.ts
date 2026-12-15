import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "@/lib/db";
import { credit } from "@/lib/billing/ledger";
import { csvCell, ledgerCsv, microToUsd, rentalsCsv, toCsv } from "@/lib/export";
import { addMachine, newWallet } from "./fixtures";
import { testDb } from "./helpers";

let sql: Sql;
beforeAll(async () => {
  sql = await testDb();
});
afterAll(async () => sql.end());

const t0 = new Date("2026-12-15T12:00:00Z");
const s = (sec: number) => new Date(t0.getTime() + sec * 1000);

describe("CSV escaping", () => {
  it("quotes commas, quotes, line breaks and edge spaces, and nothing else", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell("cr\r")).toBe('"cr\r"');
    expect(csvCell(" pad")).toBe('" pad"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(12n)).toBe("12");
    expect(csvCell(t0)).toBe("2026-12-15T12:00:00.000Z");
    expect(toCsv(["a", "b"], [[1, "x,y"]])).toBe('a,b\r\n1,"x,y"\r\n');
  });

  it("writes money as exact dollars", () => {
    expect(microToUsd(0n)).toBe("0.000000");
    expect(microToUsd(1_234_567n)).toBe("1.234567");
    expect(microToUsd(-1500n)).toBe("-0.001500");
  });
});

describe("exports", () => {
  it("rentals: one row per machine with billed seconds and spend, only this wallet", async () => {
    const w = await newWallet(sql);
    const other = await newWallet(sql);
    const id = await addMachine(sql, w, { status: "stopped", createdAt: t0, readyAt: s(30), stoppedAt: s(72.5), spent: 42_500n, note: 'Stopped by you, "early"' });
    await addMachine(sql, other, { status: "running", createdAt: t0, readyAt: s(1), spent: 1n });
    const lines = (await rentalsCsv(sql, w)).trimEnd().split("\r\n");
    expect(lines[0]).toBe("id,card,setup,started,ready,stopped,seconds_billed,usd_spent,dry_run,note");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe(`${id},a100/80Gi,jupyter,2026-12-15T12:00:00.000Z,2026-12-15T12:00:30.000Z,2026-12-15T12:01:12.500Z,42.500,0.042500,no,"Stopped by you, ""early"""`);
  });

  it("ledger: every balance change in order", async () => {
    const w = await newWallet(sql);
    await sql.begin((tx) => credit(tx, w, 2_000_000n, "grant", `g:${w}`, "Test credit, dry run"));
    await sql`INSERT INTO ledger (wallet, delta_micro, kind, ref, at) VALUES (${w}, -1500, 'charge', ${`c:${w}`}, now() + interval '1 second')`;
    const lines = (await ledgerCsv(sql, w)).trimEnd().split("\r\n");
    expect(lines[0]).toBe("id,at,kind,usd,ref,note");
    expect(lines[1]).toMatch(/,grant,2\.000000,g:\w+,"Test credit, dry run"$/);
    expect(lines[2]).toMatch(/,charge,-0\.001500,c:\w+,$/);
  });
});
