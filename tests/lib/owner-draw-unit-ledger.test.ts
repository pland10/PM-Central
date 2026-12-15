import { describe, expect, it } from "vitest";
import { parseUnitCash, parseUnitReserves } from "@/lib/owner-draw-units";

const row = (data: Record<string, unknown>, rowTypeID = 3) => ({ rowTypeID, data });

describe("parseUnitReserves", () => {
  it("each property's own reserve and which owner it belongs to", () => {
    const out = parseUnitReserves([
      row({ propertyID: "84", portfolioID: "74", reserveAmount: "500.00" }),
      row({ propertyID: "83", portfolioID: "74", reserveAmount: null }),
      row({ propertyID: "1", portfolioID: "2", reserveAmount: "250" }),
      row({ reserveAmount: "1" }, 4), // totals row
    ]);
    expect(out).toEqual({
      "84": { portfolioId: "74", reserve: 500 },
      "83": { portfolioId: "74", reserve: 0 },
      "1": { portfolioId: "2", reserve: 250 },
    });
  });
});

describe("parseUnitCash", () => {
  it("money in (debits) and out (credits) on the trust bank account, per property", () => {
    const out = parseUnitCash([
      row({ accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "83", debit: "1,834.00", credit: "" }),
      row({ accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "83", debit: "8.00" }),
      row({ accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "83", credit: "500.00" }),
      row({ accountNumber: "4000.1", accountName: "Rent - RES", propertyID: "83", credit: "1834.00" }), // not cash
      row({ accountNumber: "1006", accountName: "Security Deposit Bank Account", propertyID: "83", debit: "2200" }), // deposits held, not the owner's
      row({ accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "84", credit: "282.00" }),
      row({ accountNumber: "1001", accountName: "Residential Trust Bank Account", debit: "5" }), // no property
      row({ debit: "1" }, 4),
    ]);
    expect(out).toEqual({
      "83": { moneyIn: 1842, moneyOut: 500 },
      "84": { moneyIn: 0, moneyOut: 282 },
    });
  });

  it("reads a property column that comes back as an object", () => {
    const out = parseUnitCash([
      row({ accountNumber: "1001", accountName: "Trust", propertyID: { propertyID: "9", name: "Main" }, debit: "10" }),
    ]);
    expect(out).toEqual({ "9": { moneyIn: 10, moneyOut: 0 } });
  });
});
