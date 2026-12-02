import { fetchWithRetry, type RetryOptions } from "@/lib/http-retry";

// Shared plumbing for the LIVE Rentvine report calls (Owner Draws, Accounting
// cards, Security Deposits). Per Rentvine support (Dec 2026):
//   - the API is tier-limited: 120 req/min overall, 60/min on heavier tiers;
//   - a 429 carries a header naming the tier that was hit;
//   - quick repeated retries keep you blocked longer — wait for the window;
//   - a separate API key for reports keeps them off the syncs' budget.
// So: one retry after a long wait (Retry-After if sent, else ~20s), every 429
// logged with its rate-limit headers (to learn the tier header), and an
// optional RENTVINE_REPORTS_API_KEY / _SECRET used when both are set.
// See .claude/skills/rentvine-api (Rate limits).

const LONG_WAIT_MS = 20_000;

export function rateLimitHeaders(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  res.headers?.forEach?.((v, k) => {
    if (/rate|limit|retry|tier|throttl|quota/i.test(k)) out[k.toLowerCase()] = v;
  });
  return out;
}

function logRateLimited(url: string, res: Response, note: string) {
  let path = url;
  try {
    path = new URL(url).pathname; // never log the query (report filters)
  } catch {
    /* keep as is */
  }
  console.warn(`[rentvine] HTTP 429 on ${path} (${note}) headers=${JSON.stringify(rateLimitHeaders(res))}`);
}

// Exported so tests can skip the real wait (REPORT_RETRY.sleep).
export const REPORT_RETRY: RetryOptions = {
  attempts: 2, // one retry — never rapid-fire
  baseDelayMs: LONG_WAIT_MS, // half-jitter → waits 10–20s (or Retry-After)
  maxDelayMs: LONG_WAIT_MS,
  maxRetryAfterMs: 25_000, // pages allow 60s; leave room for the retry itself
};

function credentials(): { key: string; secret: string } | null {
  const rk = (process.env.RENTVINE_REPORTS_API_KEY || "").trim();
  const rs = (process.env.RENTVINE_REPORTS_API_SECRET || "").trim();
  if (rk && rs) return { key: rk, secret: rs };
  const k = process.env.RENTVINE_API_KEY || "";
  const s = process.env.RENTVINE_API_SECRET || "";
  return k && s ? { key: k, secret: s } : null;
}

export function reportsConfigured(): boolean {
  return credentials() !== null;
}

export function reportAuthHeader(): string | null {
  const c = credentials();
  return c ? `Basic ${Buffer.from(`${c.key}:${c.secret}`).toString("base64")}` : null;
}

// GET a report URL with the reports key, gentle retry and 429 logging.
export async function fetchReport(url: string): Promise<Response> {
  const auth = reportAuthHeader() ?? "";
  const res = await fetchWithRetry(
    url,
    { headers: { Accept: "application/json", Authorization: auth }, cache: "no-store" },
    {
      ...REPORT_RETRY,
      onRetry: (i) => {
        if (i.status === 429 && i.response) logRateLimited(url, i.response, `waiting ${Math.round(i.delayMs / 1000)}s, then one retry`);
      },
    }
  );
  if (res.status === 429) logRateLimited(url, res, "gave up");
  return res;
}
