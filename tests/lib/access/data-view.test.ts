import { describe, expect, it } from "vitest";
import { dataViewOf, redactRows, ALL_DATA } from "@/lib/access/data-view";
import type { Access } from "@/lib/access/access";

const accessWith = (keys: string[]): Access => ({
  mode: "enforced",
  roleName: "x",
  level: (k) => (keys.includes(k) ? "view" : "none"),
  can: (k) => keys.includes(k),
});

describe("data view", () => {
  it("maps access to the sensitive-data flags", () => {
    expect(dataViewOf(accessWith(["data.tenantNames", "data.export"]))).toEqual({
      ...Object.fromEntries(Object.keys(ALL_DATA).map((k) => [k, false])),
      tenantNames: true,
      export: true,
    });
  });

  it("blanks the fields a person can't see, keeps the rest", () => {
    const rows = [{ name: "Ann", email: "a@x.com", phone: "555", rent: 1200, address: "1 Main" }];
    const view = { ...ALL_DATA, tenantContact: false, leaseTerms: false };
    expect(redactRows(rows, view, { email: "tenantContact", phone: "tenantContact", rent: "leaseTerms" })).toEqual([
      { name: "Ann", email: null, phone: null, rent: null, address: "1 Main" },
    ]);
  });

  it("with full access the rows are returned untouched", () => {
    const rows = [{ email: "a@x.com" }];
    expect(redactRows(rows, ALL_DATA, { email: "tenantContact" })).toBe(rows);
  });
});
