import { describe, expect, it } from "vitest";
import { DEFAULT_QB_EXEMPT_ACCOUNTS, cleanAccountList, isQbExempt, qbDone } from "@/lib/qb-exempt";

describe("QuickBooks-exempt (trust) accounts", () => {
  it("defaults to Trust and Escrow - Standard", () => {
    expect(DEFAULT_QB_EXEMPT_ACCOUNTS).toEqual(["Trust", "Escrow - Standard"]);
  });

  it("matches the Account name exactly, ignoring case and spaces at the ends", () => {
    const list = ["Trust", "Escrow - Standard"];
    expect(isQbExempt(" trust ", list)).toBe(true);
    expect(isQbExempt("ESCROW - STANDARD", list)).toBe(true);
    expect(isQbExempt("Operating", list)).toBe(false);
    expect(isQbExempt("Trust Card", list)).toBe(false); // no partial matches
    expect(isQbExempt("", list)).toBe(false);
  });

  it("a row counts as done for QuickBooks when it's ticked or in an exempt account", () => {
    const list = ["Trust"];
    expect(qbDone({ accountName: "Trust", recordedQuickbooks: false }, list)).toBe(true);
    expect(qbDone({ accountName: "Operating", recordedQuickbooks: true }, list)).toBe(true);
    expect(qbDone({ accountName: "Operating", recordedQuickbooks: false }, list)).toBe(false);
  });

  it("cleans a saved list: trims, drops blanks and duplicates, caps length", () => {
    expect(cleanAccountList([" Trust ", "", "trust", "Escrow - Standard", 5, "x".repeat(200)])).toEqual([
      "Trust",
      "Escrow - Standard",
      "x".repeat(100),
    ]);
    expect(cleanAccountList("nope")).toEqual([]);
  });
});
