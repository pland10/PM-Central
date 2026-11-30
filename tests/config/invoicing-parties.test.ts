import { describe, expect, it } from "vitest";
import { BILLING_PARTIES, DEFAULT_BILL_TO } from "@/config/invoicing-parties";

const NEW_ADDR = "555 Broadhollow Rd., Suite 327\nMelville, NY 11747";

describe("office address (moved to 555 Broadhollow Rd.)", () => {
  it("both billing parties and the default bill-to use the new address", () => {
    expect(BILLING_PARTIES.pmi.from.addr).toBe(NEW_ADDR);
    expect(BILLING_PARTIES.lms.from.addr).toBe(NEW_ADDR);
    expect(DEFAULT_BILL_TO.addr).toBe(NEW_ADDR);
  });

  it("the PMI payment note sends checks to the new address", () => {
    expect(BILLING_PARTIES.pmi.notes).toContain(`PMI Lighthouse\n${NEW_ADDR}`);
  });

  it("the old address is gone", () => {
    const all = JSON.stringify({ BILLING_PARTIES, DEFAULT_BILL_TO });
    expect(all).not.toMatch(/Melville Park|229E/);
  });
});
