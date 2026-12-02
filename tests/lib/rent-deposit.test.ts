import { describe, expect, it } from "vitest";
import { isRentCategory, rentDepositNote, cleanRecipientList } from "@/lib/rent-deposit";

describe("isRentCategory", () => {
  it("matches the Rent category only", () => {
    expect(isRentCategory("Rent")).toBe(true);
    expect(isRentCategory("  rent ")).toBe(true);
    expect(isRentCategory("Rent Ready Cleaning")).toBe(false);
    expect(isRentCategory("")).toBe(false);
    expect(isRentCategory(null)).toBe(false);
  });
});

describe("rentDepositNote", () => {
  it("says rent was deposited for the property, with amount and date", () => {
    expect(rentDepositNote({ property: "12 Main St · Huntington", amount: -2500, date: "2026-12-01" })).toBe(
      "Rent was deposited for 12 Main St · Huntington ($2,500.00 on Dec 1)."
    );
  });

  it("copes without a date", () => {
    expect(rentDepositNote({ property: "12 Main St", amount: 1800.5, date: null })).toBe(
      "Rent was deposited for 12 Main St ($1,800.50)."
    );
  });
});

describe("cleanRecipientList", () => {
  const staff = [
    { name: "Pam", email: "pam@pmi.com" },
    { name: "John Ray", email: "jr@pmi.com" },
  ];
  it("keeps only known people, once each, lower-cased", () => {
    expect(cleanRecipientList(["JR@pmi.com", "pam@pmi.com", "jr@pmi.com", "stranger@x.com", 5], staff)).toEqual([
      "jr@pmi.com",
      "pam@pmi.com",
    ]);
  });
  it("anything that isn't a list → empty", () => {
    expect(cleanRecipientList("pam@pmi.com", staff)).toEqual([]);
  });
});
