import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn().mockResolvedValue(3),
    $executeRawUnsafe: vi.fn().mockResolvedValue(0),
  },
}));

import { prisma } from "@/lib/prisma";
import { sqlOf } from "../helpers/sql";
import { isNeverReimbursable, listCategoryUsage, setNeverReimbursable } from "@/lib/transaction-categories-db";

beforeEach(() => {
  vi.mocked(prisma.$executeRaw).mockResolvedValue(3 as never);
  vi.mocked(prisma.$executeRawUnsafe).mockResolvedValue(0 as never);
});
afterEach(() => vi.clearAllMocks());
const execSql = () => vi.mocked(prisma.$executeRaw).mock.calls.map((c) => sqlOf(c[0]));

describe("never-reimbursable categories (storage)", () => {
  it("adds the flag column on first use", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    await listCategoryUsage();
    const ddl = vi.mocked(prisma.$executeRawUnsafe).mock.calls.map((c) => String(c[0]));
    expect(ddl.some((s) => /ADD COLUMN IF NOT EXISTS never_reimbursable BOOLEAN/.test(s))).toBe(true);
  });

  it("lists each category's flag", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ name: "Payroll", n: 4, never_reimbursable: true }] as never);
    expect(await listCategoryUsage()).toEqual([{ name: "Payroll", count: 4, neverReimbursable: true }]);
  });

  it("looks up the flag case-insensitively", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ never_reimbursable: true }] as never);
    expect(await isNeverReimbursable("payroll")).toBe(true);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    expect(await isNeverReimbursable("Unknown")).toBe(false);
  });

  it("flagging fills No on existing rows and split lines that are still blank — never over a Yes", async () => {
    const filled = await setNeverReimbursable("Payroll", true);
    const sql = execSql();
    expect(sql[0]).toMatch(/UPDATE transaction_categories SET never_reimbursable/);
    const rows = sql.find((s) => /UPDATE plaid_transactions/.test(s))!;
    expect(rows).toMatch(/reimbursable = 'no'/);
    expect(rows).toMatch(/reimbursable IS NULL/);
    expect(rows).toMatch(/lower\(btrim\(category_override\)\) = lower/);
    expect(sql.some((s) => /UPDATE transaction_splits/.test(s) && /reimbursable IS NULL/.test(s))).toBe(true);
    expect(filled).toBe(6); // 3 rows + 3 lines (mocked)
  });

  it("un-flagging just clears the flag (rows keep what they have)", async () => {
    expect(await setNeverReimbursable("Payroll", false)).toBe(0);
    expect(execSql()).toHaveLength(1);
  });
});
