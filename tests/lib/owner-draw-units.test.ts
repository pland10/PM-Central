import { describe, expect, it } from "vitest";
import { unitBreakdown } from "@/lib/owner-draw-units";
import type { DrawPayment } from "@/lib/owner-draw-payments";
import type { DrawBill } from "@/lib/owner-draws";

const pay = (o: Partial<DrawPayment>): DrawPayment => ({
  id: "p",
  kind: "rent",
  payer: null,
  property: "164 W 19th St, Huntington Station",
  propertyId: null,
  propertyName: null,
  amount: 0,
  datePosted: "2026-12-01",
  status: "cleared",
  clearDate: null,
  expectedClear: null,
  returnDate: null,
  ...o,
});
const bill = (o: Partial<DrawBill>): DrawBill => ({ billId: "b", description: "x", amount: 0, dateDue: "", ...o });
const units = [
  { id: "84", street: "164 W 19th St" },
  { id: "83", street: "164 W 19th St" },
];

describe("unitBreakdown", () => {
  it("splits an owner's money by unit: received (cleared), pending, unpaid bills", () => {
    const lines = unitBreakdown({
      units,
      payments: [
        pay({ propertyId: "84", propertyName: "Main", amount: 3000 }),
        pay({ propertyId: "83", propertyName: "Cottage", amount: 1800, status: "pending" }),
        pay({ propertyId: "83", propertyName: "Cottage", amount: 100, status: "non_ach" }),
        pay({ propertyId: "84", amount: 50, status: "returned" }),
      ],
      bills: [bill({ propertyId: "84", unit: "Main", amount: 825 }), bill({ propertyId: "84", unit: "Main", amount: 132 })],
    });
    expect(lines).toMatchObject([
      { key: "84", label: "Main", received: 3000, pending: 0, bills: 957 },
      { key: "83", label: "Cottage", received: 100, pending: 1800, bills: 0 },
    ]);
    // Each unit keeps its own payments and bills, for its own links.
    expect(lines[0].payments.map((p) => p.amount)).toEqual([3000, 50]);
    expect(lines[0].billList.map((b) => b.amount)).toEqual([825, 132]);
    expect(lines[1].payments.map((p) => p.amount)).toEqual([1800, 100]);
  });

  it("nothing for a one-unit owner", () => {
    expect(unitBreakdown({ units: [units[0]], payments: [pay({ propertyId: "84", amount: 10 })], bills: [] })).toEqual([]);
  });

  it("units with no Rentvine name use the street, told apart by id when two share it", () => {
    const lines = unitBreakdown({ units, payments: [], bills: [] });
    expect(lines.map((l) => l.label)).toEqual(["164 W 19th St (#84)", "164 W 19th St (#83)"]);
    const distinct = unitBreakdown({ units: [{ id: "1", street: "1 A St" }, { id: "2", street: "2 B St" }], payments: [], bills: [] });
    expect(distinct.map((l) => l.label)).toEqual(["1 A St", "2 B St"]);
  });

  it("money not tied to one of the units gets its own line", () => {
    const lines = unitBreakdown({ units, payments: [pay({ kind: "owner", amount: 250 })], bills: [bill({ amount: 40 })] });
    expect(lines.at(-1)).toMatchObject({ key: "", label: "Not tied to a unit", received: 250, pending: 0, bills: 40 });
  });

  it("adds each unit's own reserve when Rentvine gave them", () => {
    const lines = unitBreakdown({ units, payments: [], bills: [], reserves: { "84": 500 } });
    expect(lines).toMatchObject([
      { key: "84", reserve: 500 },
      { key: "83", reserve: 0 },
    ]);
  });

  it("leaves the reserve unknown (null) without Rentvine's figures", () => {
    const [line] = unitBreakdown({ units, payments: [], bills: [] });
    expect(line).toMatchObject({ reserve: null });
  });

  it("units inside one multi-unit building get their own rows; bills match by unit", () => {
    const building = [
      { id: "48:101", street: "9 Elm St", name: "Unit 1", propertyId: "48" },
      { id: "48:102", street: "9 Elm St", name: "Unit 2", propertyId: "48" },
      { id: "48:103", street: "9 Elm St", name: "Unit 3", propertyId: "48" },
    ];
    const lines = unitBreakdown({
      units: building,
      payments: [pay({ propertyId: "48", propertyName: "9 Elm St", amount: 900 })],
      bills: [
        bill({ propertyId: "48", unitId: "102", amount: 75 }),
        bill({ propertyId: "48", amount: 20 }),
      ],
      reserves: { "48": 500 },
    });
    expect(lines.map((l) => l.label)).toEqual(["Unit 1", "Unit 2", "Unit 3", "Not tied to a unit"]);
    expect(lines[1]).toMatchObject({ key: "48:102", bills: 75, reserve: null });
    // Rentvine payments only carry the building, so they can't be split by unit.
    expect(lines[3]).toMatchObject({ key: "", received: 900, bills: 20 });
  });
});
