import { describe, expect, it } from "vitest";
import { parseUnitReserves } from "@/lib/owner-draw-units";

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
