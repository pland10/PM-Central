import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Access is checked by apiGuard (tests/lib/access); these tests cover the route itself.
vi.mock("@/lib/access/access", async (orig) => ({ ...(await orig<object>()), apiGuard: async () => null }));

vi.mock("@/config/features", () => ({ isFeatureEnabled: () => true }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/lib/owner-draws-db", () => ({
  getDrawRecord: vi.fn(),
  listDrawRecords: vi.fn(async () => []),
  setDrawOverride: vi.fn(async () => {}),
  setDrawStatus: vi.fn(async () => {}),
  setDrawLock: vi.fn(async () => {}),
  setDrawUnitValue: vi.fn(async () => {}),
  listDrawUnitRecords: vi.fn(async () => []),
}));
vi.mock("@/lib/owner-draws-rentvine", () => ({ loadOwnerDrawData: vi.fn() }));

import { getCurrentUser } from "@/lib/auth/supabase-server";
import * as db from "@/lib/owner-draws-db";
import { loadOwnerDrawData } from "@/lib/owner-draws-rentvine";
import { monthKeyET, type DrawRecord } from "@/lib/owner-draws";
import { GET, POST } from "@/app/api/accounting/owner-draws/route";

const MONTH = monthKeyET();
const post = (body: unknown) =>
  POST(
    new NextRequest("https://pmilighthouse.app/api/accounting/owner-draws", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );

const rec = (r: Partial<DrawRecord> = {}): DrawRecord => ({
  portfolioId: "75",
  balanceOverride: null,
  reserveOverride: null,
  unpaidOverride: null,
  note: "",
  approvedAt: null,
  approvedBy: null,
  paidAt: null,
  paidBy: null,
  lockedAt: null,
  lockedBy: null,
  snapshot: null,
  ...r,
});

const live = {
  ok: true as const,
  portfolios: [{ portfolioId: "75", name: "Grant", owners: ["Ann"], balance: 3000, reserve: 500, unpaid: 100, hold: false }],
  bills: new Map([["75", [{ billId: "1", description: "Pest Control", amount: 100, dateDue: "" }]]]),
  asOf: "2026-11-27T12:00:00.000Z",
};

const asAdmin = () =>
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u1", email: "boss@x.com", name: "Boss", role: "admin" } as never);
const asCoordinator = () =>
  vi.mocked(getCurrentUser).mockResolvedValue({ id: "u2", email: "jr@x.com", name: "JR", role: "user" } as never);

beforeEach(() => {
  asAdmin();
  vi.stubEnv("ACCOUNTING_ALLOWED_EMAILS", "boss@x.com, jr@x.com");
  vi.mocked(db.getDrawRecord).mockResolvedValue(rec());
  vi.mocked(loadOwnerDrawData).mockResolvedValue(live);
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
});

describe("POST /api/accounting/owner-draws", () => {
  it("edits a number, resets it with null, and returns the saved record", async () => {
    const res = await post({ month: MONTH, portfolioId: "75", action: "set", field: "reserve", value: 250 });
    expect(res.status).toBe(200);
    expect(db.setDrawOverride).toHaveBeenCalledWith(MONTH, "75", "reserve", 250, "Boss");
    expect((await res.json()).record).toMatchObject({ portfolioId: "75" });

    await post({ month: MONTH, portfolioId: "75", action: "set", field: "unpaid", value: null });
    expect(db.setDrawOverride).toHaveBeenLastCalledWith(MONTH, "75", "unpaid", null, "Boss");
  });

  it("rejects bad input", async () => {
    expect((await post({ month: "2026-13", portfolioId: "75", action: "paid" })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "", action: "paid" })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "75", action: "set", field: "rent", value: 1 })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "75", action: "set", field: "reserve", value: "abc" })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "75", action: "set", field: "reserve", value: 1e10 })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "75", action: "nope" })).status).toBe(400);
    expect((await post({ month: MONTH, portfolioId: "75", action: "note", value: "x" })).status).toBe(400);
  });

  it("won't change the numbers on a row marked paid", async () => {
    vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ paidAt: "2026-11-05T00:00:00Z" }));
    const res = await post({ month: MONTH, portfolioId: "75", action: "set", field: "reserve", value: 250 });
    expect(res.status).toBe(409);
    expect(db.setDrawOverride).not.toHaveBeenCalled();
  });

  it("approving freezes today's Rentvine figures", async () => {
    const res = await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 2400 });
    expect(res.status).toBe(200);
    expect(loadOwnerDrawData).toHaveBeenCalledWith("75", { fresh: true }); // never a cached copy
    expect(db.setDrawStatus).toHaveBeenCalledWith(MONTH, "75", "approved", true, "Boss", {
      name: "Grant",
      owners: ["Ann"],
      balance: 3000,
      reserve: 500,
      unpaid: 100,
      hold: false,
      bills: [{ billId: "1", description: "Pest Control", amount: 100, dateDue: "" }],
    });
  });

  it("approves on the figures shown when Rentvine is briefly busy (cached fallback)", async () => {
    // Rentvine is rate-limiting, so loadOwnerDrawData hands back the last good
    // (cached) figures flagged stale. They match what the approver saw
    // (expectDue 2400 = 3000 - 500 - 100), so the approval goes through on them
    // instead of failing.
    vi.mocked(loadOwnerDrawData).mockResolvedValue({ ...live, stale: true, staleReason: "Rentvine is busy right now" });
    const res = await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 2400 });
    expect(res.status).toBe(200);
    expect(db.setDrawStatus).toHaveBeenCalledWith(
      MONTH,
      "75",
      "approved",
      true,
      "Boss",
      expect.objectContaining({ balance: 3000, reserve: 500, unpaid: 100 })
    );
  });

  it("still refuses busy-fallback figures that don't match what was approved", async () => {
    vi.mocked(loadOwnerDrawData).mockResolvedValue({ ...live, stale: true, staleReason: "Rentvine is busy right now" });
    const res = await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 1999 });
    expect(res.status).toBe(409);
    expect(db.setDrawStatus).not.toHaveBeenCalled();
  });

  it("can't approve when Rentvine is busy and nothing is cached to fall back on", async () => {
    vi.mocked(loadOwnerDrawData).mockResolvedValue({
      ok: false,
      status: 429,
      error: "Rentvine is busy right now (too many requests). Wait a minute and hit Retry.",
      busy: true,
    });
    const res = await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 2400 });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: string }).error).toMatch(/busy/i);
    expect(db.setDrawStatus).not.toHaveBeenCalled();
  });

  it("refuses to approve when Rentvine moved since the page loaded", async () => {
    const res = await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 1999 });
    expect(res.status).toBe(409);
    expect(db.setDrawStatus).not.toHaveBeenCalled();
  });

  it("only approvers approve; the coordinator can still edit and mark paid", async () => {
    asCoordinator();
    expect((await post({ month: MONTH, portfolioId: "75", action: "approve", expectDue: 2400 })).status).toBe(403);
    expect((await post({ month: MONTH, portfolioId: "75", action: "unapprove" })).status).toBe(403);
    expect((await post({ month: MONTH, portfolioId: "75", action: "set", field: "unpaid", value: 1 })).status).toBe(200);
    expect((await post({ month: MONTH, portfolioId: "75", action: "paid" })).status).toBe(200);
    expect(db.setDrawStatus).toHaveBeenCalledWith(MONTH, "75", "paid", true, "JR", expect.objectContaining({ balance: 3000 }));
  });

  it("marking paid on an already-frozen row doesn't call Rentvine", async () => {
    const snapshot = { name: "Grant", owners: [], balance: 1, reserve: 0, unpaid: 0, hold: false, bills: [] };
    vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ approvedAt: "x", snapshot }));
    await post({ month: MONTH, portfolioId: "75", action: "paid" });
    expect(loadOwnerDrawData).not.toHaveBeenCalled();
    expect(db.setDrawStatus).toHaveBeenCalledWith(MONTH, "75", "paid", true, "Boss", null);
  });

  it("can't approve a past month that was never frozen", async () => {
    const res = await post({ month: "2020-01", portfolioId: "75", action: "approve", expectDue: 0 });
    expect(res.status).toBe(409);
  });

  it("undoes approval and paid", async () => {
    await post({ month: MONTH, portfolioId: "75", action: "unapprove" });
    expect(db.setDrawStatus).toHaveBeenCalledWith(MONTH, "75", "approved", false, "Boss", null);
    await post({ month: MONTH, portfolioId: "75", action: "unpaid" });
    expect(db.setDrawStatus).toHaveBeenLastCalledWith(MONTH, "75", "paid", false, "Boss", null);
  });

  it("locks a row: freezes today's figures, no approver needed", async () => {
    asCoordinator();
    const res = await post({ month: MONTH, portfolioId: "75", action: "lock", expectDue: 2400 });
    expect(res.status).toBe(200);
    expect(loadOwnerDrawData).toHaveBeenCalledWith("75", { fresh: true });
    expect(db.setDrawLock).toHaveBeenCalledWith(
      MONTH,
      "75",
      true,
      "JR",
      expect.objectContaining({ balance: 3000, reserve: 500, unpaid: 100 })
    );
  });

  it("refuses to lock when Rentvine moved since the page loaded", async () => {
    const res = await post({ month: MONTH, portfolioId: "75", action: "lock", expectDue: 1999 });
    expect(res.status).toBe(409);
    expect(db.setDrawLock).not.toHaveBeenCalled();
  });

  it("locking an already-frozen row doesn't call Rentvine", async () => {
    const snapshot = { name: "Grant", owners: [], balance: 1, reserve: 0, unpaid: 0, hold: false, bills: [] };
    vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ approvedAt: "x", snapshot }));
    await post({ month: MONTH, portfolioId: "75", action: "lock" });
    expect(loadOwnerDrawData).not.toHaveBeenCalled();
    expect(db.setDrawLock).toHaveBeenCalledWith(MONTH, "75", true, "Boss", null);
  });

  it("unlocks a row", async () => {
    await post({ month: MONTH, portfolioId: "75", action: "unlock" });
    expect(db.setDrawLock).toHaveBeenCalledWith(MONTH, "75", false, "Boss", null);
  });

  it("won't change the numbers on a locked row", async () => {
    vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ lockedAt: "2026-11-05T00:00:00Z" }));
    const res = await post({ month: MONTH, portfolioId: "75", action: "set", field: "reserve", value: 250 });
    expect(res.status).toBe(409);
    expect(db.setDrawOverride).not.toHaveBeenCalled();
  });

  it("GET returns the month's saved records for the live poll", async () => {
    vi.mocked(db.listDrawRecords).mockResolvedValue([rec({ lockedAt: "2026-11-05T00:00:00Z", lockedBy: "Boss" })]);
    const res = await GET(new NextRequest(`https://pmilighthouse.app/api/accounting/owner-draws?month=${MONTH}`));
    expect(res.status).toBe(200);
    expect((await res.json()).records).toHaveLength(1);
    expect(db.listDrawRecords).toHaveBeenCalledWith(MONTH);
  });

  it("is hidden from people without Accounting", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ id: "u3", email: "x@y.com", role: "user" } as never);
    expect((await post({ month: MONTH, portfolioId: "75", action: "paid" })).status).toBe(404);
  });

  describe("unit rows (owners with 2+ units)", () => {
    beforeEach(() => {
      asCoordinator();
      vi.mocked(db.getDrawRecord).mockResolvedValue(rec());
    });

    it("saves one unit's number for the month and returns the month's unit records", async () => {
      vi.mocked(db.listDrawUnitRecords).mockResolvedValue([
        { portfolioId: "75", propertyId: "84", balance: 1200, reserve: null, unpaid: null },
      ]);
      const res = await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "balance", value: 1200.456 });
      expect(res.status).toBe(200);
      expect(db.setDrawUnitValue).toHaveBeenCalledWith(MONTH, "75", "84", "balance", 1200.46, "JR");
      const body = await res.json();
      expect(body.unitRecords).toEqual([{ portfolioId: "75", propertyId: "84", balance: 1200, reserve: null, unpaid: null }]);
      expect(body.record).toBeTruthy();
    });

    it("null puts a unit number back to its default", async () => {
      await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "reserve", value: null });
      expect(db.setDrawUnitValue).toHaveBeenCalledWith(MONTH, "75", "84", "reserve", null, "JR");
    });

    it("refuses a missing unit, a bad field or a bad amount", async () => {
      expect((await post({ month: MONTH, portfolioId: "75", action: "unitSet", field: "balance", value: 1 })).status).toBe(400);
      expect((await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "due", value: 1 })).status).toBe(400);
      expect((await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "balance", value: "x" })).status).toBe(400);
      expect(db.setDrawUnitValue).not.toHaveBeenCalled();
    });

    it("won't change a unit once the owner is locked or paid", async () => {
      vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ lockedAt: "2026-12-01T00:00:00Z" }));
      expect((await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "balance", value: 1 })).status).toBe(409);
      vi.mocked(db.getDrawRecord).mockResolvedValue(rec({ paidAt: "2026-12-01T00:00:00Z" }));
      expect((await post({ month: MONTH, portfolioId: "75", propertyId: "84", action: "unitSet", field: "balance", value: 1 })).status).toBe(409);
      expect(db.setDrawUnitValue).not.toHaveBeenCalled();
    });

    it("the poll also returns the month's unit records, so edits show on other screens", async () => {
      vi.mocked(db.listDrawUnitRecords).mockResolvedValue([
        { portfolioId: "75", propertyId: "83", balance: null, reserve: 0, unpaid: null },
      ]);
      const res = await GET(new NextRequest(`https://pmilighthouse.app/api/accounting/owner-draws?month=${MONTH}`));
      const body = await res.json();
      expect(body.unitRecords).toEqual([{ portfolioId: "75", propertyId: "83", balance: null, reserve: 0, unpaid: null }]);
    });
  });
});
