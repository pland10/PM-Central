import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { jsonResponse, stubFetch } from "../helpers/fetch";
import { clearOwnerDrawCache, loadOwnerDrawData, reportRetry } from "@/lib/owner-draws-rentvine";

const balances = {
  rows: [
    {
      rowTypeID: 3,
      data: {
        portfolioID: "75",
        portfolioName: "Grant Holdings",
        contacts: JSON.stringify([{ name: "Ann Owner", percentOwned: "100" }]),
        operatingBalance: "500.00",
        totalReserveAmount: "500.00",
        accountsPayableBalance: "370.32",
        holdDistributions: "0",
      },
    },
    { rowTypeID: 4, data: { operatingBalance: "1" } },
  ],
};
const payables = {
  rows: [
    { rowTypeID: 3, data: { portfolioID: "75", billID: "3018", description: "Leak", amountUnpaid: "345.32", dateDue: "2026-11-19", isVoided: "0" } },
    { rowTypeID: 3, data: { portfolioID: "75", billID: "3000", description: "Notice", amountUnpaid: "25.00", dateDue: "2026-11-14", isVoided: "0" } },
    { rowTypeID: 3, data: { portfolioID: "75", billID: "1", description: "Old", amountUnpaid: "99", isVoided: "1" } },
  ],
};

describe("loadOwnerDrawData", () => {
  beforeEach(() => {
    vi.stubEnv("RENTVINE_API_KEY", "k");
    vi.stubEnv("RENTVINE_API_SECRET", "s");
    vi.stubEnv("RENTVINE_BASE_URL", "https://rv.example/api/manager");
    reportRetry.sleep = async () => {}; // retries without the real backoff wait
    clearOwnerDrawCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("reads both reports and itemizes each portfolio's unpaid bills", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const res = await loadOwnerDrawData();
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.portfolios).toHaveLength(1);
    expect(res.portfolios[0]).toMatchObject({ portfolioId: "75", name: "Grant Holdings", unpaid: 370.32 });
    expect(res.bills.get("75")!.map((b) => b.billId)).toEqual(["3018", "3000"]);

    // Payables asks for unpaid, non-voided lines.
    const payUrl = fetchMock.mock.calls.map((c) => new URL(String(c[0]))).find((u) => u.pathname.endsWith("payables"))!;
    const body = JSON.parse(payUrl.searchParams.get("json")!);
    expect(body.filters).toEqual(
      expect.arrayContaining([
        { name: "isPaid", comparator: "booleanFalse" },
        { name: "isVoided", comparator: "booleanFalse" },
      ])
    );
  });

  it("filters both reports to one portfolio when asked", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    await loadOwnerDrawData("75");
    for (const call of fetchMock.mock.calls) {
      const body = JSON.parse(new URL(String(call[0])).searchParams.get("json")!);
      expect(body.filters).toContainEqual({ name: "portfolioID", comparator: "equals", value: "75" });
    }
  });

  it("retries when Rentvine rate-limits (HTTP 429), then loads", async () => {
    let balanceCalls = 0;
    stubFetch([
      [/reports\/portfolio-balances$/, () => (++balanceCalls === 1 ? jsonResponse("slow down", { status: 429 }) : jsonResponse(balances))],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const res = await loadOwnerDrawData();
    expect(res.ok).toBe(true);
    expect(balanceCalls).toBe(2);
  });

  it("returns an error result when Rentvine fails", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse("boom", { status: 500 })],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const res = await loadOwnerDrawData();
    expect(res).toMatchObject({ ok: false, status: 500 });
    // A persistent 5xx gets one patient retry (2 tries) — never rapid-fire (Rentvine support) before giving up.
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes("portfolio-balances"))).toHaveLength(2);
  });

  describe("units: true (the Owner Draws page)", () => {
    const properties = {
      rows: [
        { rowTypeID: 3, data: { propertyID: "84", portfolioID: "75", reserveAmount: "500.00" } },
        { rowTypeID: 3, data: { propertyID: "83", portfolioID: "75", reserveAmount: "" } },
        { rowTypeID: 3, data: { propertyID: "10", portfolioID: "9", reserveAmount: "500.00" } }, // one-unit owner
      ],
    };
    const ledger = {
      rows: [
        { rowTypeID: 3, data: { accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "83", debit: "1834.00" } },
        { rowTypeID: 3, data: { accountNumber: "1001", accountName: "Residential Trust Bank Account", propertyID: "84", credit: "282.00" } },
      ],
    };

    it("adds each property's reserve, and this month's trust money in/out for owners with 2+ units", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-15T15:00:00Z"));
      const fetchMock = stubFetch([
        [/reports\/portfolio-balances$/, jsonResponse(balances)],
        [/reports\/payables$/, jsonResponse(payables)],
        [/reports\/property$/, jsonResponse(properties)],
        [/reports\/general-ledger$/, jsonResponse(ledger)],
      ]);
      const res = await loadOwnerDrawData(undefined, { units: true });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.unitReserves).toEqual({ "84": 500, "83": 0, "10": 500 });
      expect(res.unitCash).toEqual({ "83": { moneyIn: 1834, moneyOut: 0 }, "84": { moneyIn: 0, moneyOut: 282 } });

      const glUrl = fetchMock.mock.calls.map((c) => new URL(String(c[0]))).find((u) => u.pathname.endsWith("general-ledger"))!;
      const body = JSON.parse(glUrl.searchParams.get("json")!);
      expect(body.filters).toEqual(
        expect.arrayContaining([
          { name: "datePosted", comparator: "betweenDate", startDate: "2026-12-01", endDate: "2026-12-31" },
          { name: "accountingBasis", comparator: "basisCash" },
          { name: "portfolioID", comparator: "in", values: ["75"] }, // only the multi-unit owner
        ])
      );
    });

    it("skips the ledger when no owner has two units", async () => {
      const fetchMock = stubFetch([
        [/reports\/portfolio-balances$/, jsonResponse(balances)],
        [/reports\/payables$/, jsonResponse(payables)],
        [/reports\/property$/, jsonResponse({ rows: [properties.rows[2]] })],
      ]);
      const res = await loadOwnerDrawData(undefined, { units: true });
      expect(res.ok && res.unitCash).toEqual({});
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("general-ledger"))).toBe(false);
    });

    it("still loads the owners when the per-unit reports fail", async () => {
      stubFetch([
        [/reports\/portfolio-balances$/, jsonResponse(balances)],
        [/reports\/payables$/, jsonResponse(payables)],
        [/reports\/property$/, jsonResponse("boom", { status: 500 })],
      ]);
      const res = await loadOwnerDrawData(undefined, { units: true });
      expect(res.ok).toBe(true);
      expect(res.ok && res.unitReserves).toBeUndefined();
      expect(res.ok && res.unitCash).toBeUndefined();
      expect(res.ok && res.unitError).toMatch(/property report failed \(HTTP 500\)/);
    });

    it("isn't fetched without units: true (approve snapshots stay two calls)", async () => {
      const fetchMock = stubFetch([
        [/reports\/portfolio-balances$/, jsonResponse(balances)],
        [/reports\/payables$/, jsonResponse(payables)],
      ]);
      await loadOwnerDrawData("75");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  it("says so when Rentvine isn't configured", async () => {
    vi.stubEnv("RENTVINE_API_KEY", "");
    const res = await loadOwnerDrawData();
    expect(res).toMatchObject({ ok: false, status: 503 });
  });

  it("runs the two reports one after the other, not at the same time", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const slow = (body: unknown) => async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return jsonResponse(body);
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => (String(input).includes("portfolio-balances") ? slow(balances)() : slow(payables)()))
    );
    const res = await loadOwnerDrawData();
    expect(res.ok).toBe(true);
    expect(maxInFlight).toBe(1);
  });

  it("serves a reload within a few minutes from cache (no new Rentvine calls)", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const first = await loadOwnerDrawData();
    const second = await loadOwnerDrawData();
    expect(fetchMock).toHaveBeenCalledTimes(2); // one call per report, once
    expect(second.ok && first.ok && second.asOf).toBe(first.ok && first.asOf);
  });

  it("refetches once the cache is older than the TTL", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    await loadOwnerDrawData();
    vi.setSystemTime(new Date("2026-11-27T12:06:00Z"));
    await loadOwnerDrawData();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("fresh: true skips the cache (Refresh button, approve snapshot)", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    await loadOwnerDrawData();
    await loadOwnerDrawData(undefined, { fresh: true });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("caches each portfolio filter separately", async () => {
    const fetchMock = stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse(balances)],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    await loadOwnerDrawData();
    await loadOwnerDrawData("75");
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("if Rentvine is busy, falls back to the last good figures and says how old they are", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-27T12:00:00Z"));
    let busy = false;
    stubFetch([
      [/reports\/portfolio-balances$/, () => (busy ? jsonResponse("slow down", { status: 429 }) : jsonResponse(balances))],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const good = await loadOwnerDrawData();
    vi.setSystemTime(new Date("2026-11-27T12:20:00Z"));
    busy = true;
    const res = await loadOwnerDrawData();
    expect(res).toMatchObject({ ok: true, stale: true, staleReason: expect.stringMatching(/busy/i) });
    expect(res.ok && res.asOf).toBe(good.ok && good.asOf);
  });

  it("a 429 with nothing cached comes back as a friendly 'busy' error", async () => {
    stubFetch([
      [/reports\/portfolio-balances$/, jsonResponse("slow down", { status: 429 })],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    const res = await loadOwnerDrawData();
    expect(res).toMatchObject({ ok: false, status: 429, busy: true });
    expect(!res.ok && res.error).toMatch(/busy/i);
  });

  it("never caches a failure", async () => {
    let fail = true;
    stubFetch([
      [/reports\/portfolio-balances$/, () => (fail ? jsonResponse("boom", { status: 500 }) : jsonResponse(balances))],
      [/reports\/payables$/, jsonResponse(payables)],
    ]);
    expect((await loadOwnerDrawData()).ok).toBe(false);
    fail = false;
    expect((await loadOwnerDrawData()).ok).toBe(true);
  });
});
