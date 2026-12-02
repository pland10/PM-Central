import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { $queryRaw: vi.fn(), $executeRaw: vi.fn().mockResolvedValue(1), $executeRawUnsafe: vi.fn().mockResolvedValue(0) },
}));

import { prisma } from "@/lib/prisma";
import { sqlOf } from "../helpers/sql";
import { getQbExemptAccounts, qbExemptSql, saveQbExemptAccounts } from "@/lib/qb-exempt-db";

afterEach(() => vi.clearAllMocks());

describe("QuickBooks-exempt accounts storage", () => {
  it("nothing saved → the default (Trust, Escrow - Standard)", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    expect(await getQbExemptAccounts()).toEqual(["Trust", "Escrow - Standard"]);
  });

  it("a saved list wins, even an empty one", async () => {
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ value: ["Trust"] }] as never);
    expect(await getQbExemptAccounts()).toEqual(["Trust"]);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([{ value: [] }] as never);
    expect(await getQbExemptAccounts()).toEqual([]);
  });

  it("DB error → the default, so the page still works", async () => {
    vi.mocked(prisma.$queryRaw).mockRejectedValue(new Error("down"));
    expect(await getQbExemptAccounts()).toEqual(["Trust", "Escrow - Standard"]);
  });

  it("saves a cleaned list with who changed it", async () => {
    await saveQbExemptAccounts([" Trust ", "trust", "Escrow - Standard"], "paul@x.com");
    const vals = (vi.mocked(prisma.$executeRaw).mock.calls[0][0] as { values: unknown[] }).values;
    expect(vals).toContain(JSON.stringify(["Trust", "Escrow - Standard"]));
    expect(vals).toContain("paul@x.com");
  });

  it("SQL condition matches account_name case-insensitively; an empty list matches nothing", () => {
    const q = qbExemptSql(["Trust", "Escrow - Standard"]) as unknown as { values: unknown[] };
    expect(sqlOf(q)).toMatch(/lower\(btrim\(coalesce\(account_name/);
    expect(q.values).toContainEqual(["trust", "escrow - standard"]);
    expect(sqlOf(qbExemptSql([]))).toMatch(/false/i);
  });
});
