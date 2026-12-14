import { describe, expect, it } from "vitest";
import { groupDrawPayments, paymentStatus, paymentTotals, notClearedCount, type DrawPayment } from "@/lib/owner-draw-payments";

const row = (o: Record<string, unknown>) => ({
  source_id: "rvpay_1",
  portfolio_id: "75",
  status: "cleared",
  amount: 1500,
  tenant: "Jane Renter",
  property_address: "12 Oak Ave",
  date_posted: "2026-12-01",
  clear_date: "2026-12-03",
  expected_clear: null,
  return_date: null,
  ...o,
});

describe("groupDrawPayments", () => {
  it("groups by portfolio, oldest first, and marks owner contributions", () => {
    const g = groupDrawPayments(
      [
        row({ source_id: "rvpay_2", date_posted: "2026-12-05", status: "pending", clear_date: null, expected_clear: "2026-12-09" }),
        row({}),
        row({ source_id: "rvown_3", portfolio_id: "9", tenant: "Able Trust", amount: 200 }),
      ],
      { tenantNames: true }
    );
    expect(g["75"].map((p) => p.id)).toEqual(["rvpay_1", "rvpay_2"]);
    expect(g["9"][0]).toMatchObject({ kind: "owner", payer: "Able Trust", amount: 200 });
    expect(g["75"][0]).toMatchObject({ kind: "rent", payer: "Jane Renter", property: "12 Oak Ave", status: "cleared", clearDate: "2026-12-03" });
  });

  it("keeps which Rentvine property (unit) each payment was for, when the sync saved it", () => {
    const g = groupDrawPayments([row({ property_id: "84", property_name: "Main" }), row({ source_id: "rvpay_2" })], { tenantNames: true });
    expect(g["75"][0]).toMatchObject({ propertyId: "84", propertyName: "Main" });
    expect(g["75"][1]).toMatchObject({ propertyId: null, propertyName: null });
  });

  it("blanks tenant names for people who can't see them (owner names stay)", () => {
    const g = groupDrawPayments([row({}), row({ source_id: "rvown_3", tenant: "Able Trust" })], { tenantNames: false });
    expect(g["75"][0].payer).toBeNull();
    expect(g["75"][1].payer).toBe("Able Trust");
  });

  it("skips rows with no portfolio and voided payments", () => {
    const g = groupDrawPayments([row({ portfolio_id: null }), row({ status: "voided" })], { tenantNames: true });
    expect(g).toEqual({});
  });
});

describe("paymentStatus", () => {
  const p = (o: Partial<DrawPayment>): DrawPayment => ({
    id: "x",
    kind: "rent",
    payer: null,
    property: null,
    propertyId: null,
    propertyName: null,
    amount: 1,
    datePosted: "2026-12-01",
    status: "cleared",
    clearDate: null,
    expectedClear: null,
    returnDate: null,
    ...o,
  });
  it("says cleared / pending / returned / received, with dates", () => {
    expect(paymentStatus(p({ status: "cleared", clearDate: "2026-12-03" }))).toEqual({ label: "Cleared Dec 3", tone: "green" });
    expect(paymentStatus(p({ status: "pending", expectedClear: "2026-12-09" }))).toEqual({ label: "Pending · clears ~Dec 9", tone: "amber" });
    expect(paymentStatus(p({ status: "pending" }))).toEqual({ label: "Pending", tone: "amber" });
    expect(paymentStatus(p({ status: "returned", returnDate: "2026-12-04" }))).toEqual({ label: "Returned Dec 4", tone: "red" });
    expect(paymentStatus(p({ status: "non_ach" }))).toEqual({ label: "Received (not ACH)", tone: "slate" });
  });

  it("totals cleared vs pending (returned counts for neither)", () => {
    expect(
      paymentTotals([
        p({ status: "cleared", amount: 100 }),
        p({ status: "non_ach", amount: 50 }),
        p({ status: "pending", amount: 25.5 }),
        p({ status: "returned", amount: 999 }),
      ])
    ).toEqual({ cleared: 150, pending: 25.5 });
  });
});

describe("notClearedCount", () => {
  const p = (status: DrawPayment["status"]) => ({ status }) as DrawPayment;
  it("counts pending and returned payments; cleared and non-ACH are done", () => {
    expect(notClearedCount([p("cleared"), p("non_ach")])).toBe(0);
    expect(notClearedCount([p("cleared"), p("pending"), p("returned")])).toBe(2);
  });
});
