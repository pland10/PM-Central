import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REPORT_RETRY, fetchReport, rateLimitHeaders, reportAuthHeader, reportsConfigured } from "@/lib/rentvine-reports";

const resp = (status: number, headers: Record<string, string> = {}) =>
  ({ ok: status < 300, status, headers: new Headers(headers) }) as Response;

beforeEach(() => {
  vi.stubEnv("RENTVINE_API_KEY", "main-key");
  vi.stubEnv("RENTVINE_API_SECRET", "main-secret");
  REPORT_RETRY.sleep = vi.fn(async () => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const basic = (k: string, s: string) => `Basic ${Buffer.from(`${k}:${s}`).toString("base64")}`;

describe("live Rentvine reports", () => {
  it("use the main key by default", () => {
    expect(reportsConfigured()).toBe(true);
    expect(reportAuthHeader()).toBe(basic("main-key", "main-secret"));
  });

  it("use the separate reports key when both parts are set (so they don't share the syncs' limit)", () => {
    vi.stubEnv("RENTVINE_REPORTS_API_KEY", "rep-key");
    vi.stubEnv("RENTVINE_REPORTS_API_SECRET", "rep-secret");
    expect(reportAuthHeader()).toBe(basic("rep-key", "rep-secret"));
    vi.stubEnv("RENTVINE_REPORTS_API_SECRET", ""); // half-set → main key
    expect(reportAuthHeader()).toBe(basic("main-key", "main-secret"));
  });

  it("not configured without any key", () => {
    vi.stubEnv("RENTVINE_API_KEY", "");
    expect(reportsConfigured()).toBe(false);
    expect(reportAuthHeader()).toBeNull();
  });

  it("on a 429: one retry only, after a long wait — no rapid-fire retries", async () => {
    const fetchMock = vi.fn().mockResolvedValue(resp(429));
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await fetchReport("https://rv/reports/x");
    expect(res.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const waited = vi.mocked(REPORT_RETRY.sleep!).mock.calls[0][0] as number;
    expect(waited).toBeGreaterThanOrEqual(10_000);
  });

  it("waits what Rentvine's Retry-After asks (capped)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(resp(429, { "Retry-After": "12" })).mockResolvedValueOnce(resp(200)));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await fetchReport("https://rv/reports/x")).status).toBe(200);
    expect(vi.mocked(REPORT_RETRY.sleep!).mock.calls[0][0]).toBeGreaterThanOrEqual(12_000);
  });

  it("logs every rate-limit header Rentvine sends on a 429 (to learn the tier header)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(resp(429, { "X-RateLimit-Tier": "reports", "X-RateLimit-Remaining": "0", "Content-Type": "text/plain" }))
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await fetchReport("https://rv/reports/portfolio-balances?json=secret");
    const line = warn.mock.calls.map((c) => c.join(" ")).find((l) => /429/.test(l))!;
    expect(line).toMatch(/x-ratelimit-tier.*reports/i);
    expect(line).toMatch(/portfolio-balances/);
    expect(line).not.toMatch(/content-type/i);
    expect(line).not.toMatch(/secret/); // no query string in logs
  });

  it("picks out only rate-limit-ish headers", () => {
    expect(rateLimitHeaders(resp(429, { "Retry-After": "5", "X-Throttle-Tier": "t2", Server: "nginx" }))).toEqual({
      "retry-after": "5",
      "x-throttle-tier": "t2",
    });
  });
});
