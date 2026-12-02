import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: { property: { findFirst: vi.fn() } } }));
vi.mock("@/lib/access/access", () => ({ getAccess: vi.fn(async () => ({ can: () => true })) }));
vi.mock("@/lib/transaction-categories-db", () => ({
  resolveCategoryForSave: vi.fn(async (input: string) => ({ name: input.trim(), isNew: false })),
  isNeverReimbursable: vi.fn(async (name: string) => name.toLowerCase() === "payroll"),
}));

import { checkAnnotationPatch } from "@/lib/annotation-checks";

afterEach(() => vi.clearAllMocks());
const run = async (patch: Record<string, unknown>) => {
  const r = await checkAnnotationPatch(patch as never, { email: "paul@pmi.com" });
  if ("error" in r) throw new Error(r.error);
  return r.patch;
};

describe("never-reimbursable categories", () => {
  it("setting a flagged category also sets Reimbursable = No", async () => {
    expect(await run({ categoryOverride: "Payroll" })).toEqual({ categoryOverride: "Payroll", reimbursable: "no" });
  });

  it("an unflagged category leaves Reimbursable alone", async () => {
    expect(await run({ categoryOverride: "Repairs" })).toEqual({ categoryOverride: "Repairs" });
  });

  it("clearing the category, or editing anything else, doesn't touch Reimbursable", async () => {
    expect(await run({ categoryOverride: "" })).toEqual({ categoryOverride: "" });
    expect(await run({ recordedQuickbooks: true })).toEqual({ recordedQuickbooks: true });
  });

  it("an explicit Reimbursable in the same save wins (the override)", async () => {
    expect(await run({ categoryOverride: "Payroll", reimbursable: "yes" })).toEqual({ categoryOverride: "Payroll", reimbursable: "yes" });
  });
});

describe("Rent category", () => {
  it("picking Rent sets Reimbursable = Yes (any capitalization)", async () => {
    expect(await run({ categoryOverride: "Rent" })).toEqual({ categoryOverride: "Rent", reimbursable: "yes" });
    expect(await run({ categoryOverride: "rent" })).toEqual({ categoryOverride: "rent", reimbursable: "yes" });
  });

  it("an explicit Reimbursable in the same save still wins", async () => {
    expect(await run({ categoryOverride: "Rent", reimbursable: "no" })).toEqual({ categoryOverride: "Rent", reimbursable: "no" });
  });

  it("only the Rent category — not one that merely contains the word", async () => {
    expect(await run({ categoryOverride: "Rent Ready Cleaning" })).toEqual({ categoryOverride: "Rent Ready Cleaning" });
  });
});
