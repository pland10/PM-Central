// When a sync counts as "stale" for the Sync problem push alert.
//
// The hourly-tier syncs run every 2h by day (11:05 … 23:05 UTC) and once
// overnight (03:05), so there's a planned ~8h gap before the first morning
// run. Like the daily health report (leadsimple-search health_check.py), only
// daytime hours count toward an hourly sync's 6h limit — otherwise every
// morning before 11:05 UTC looks like a failure. Daily syncs use plain hours.

const DAY_START_MIN = 11 * 60 + 5; // 11:05 UTC
const DAY_END_MIN = 23 * 60 + 5; // 23:05 UTC
const MIN = 60_000;
const DAY = 86_400_000;

export const STALE_HOURLY_H = 6; // daytime hours without a run
export const STALE_DAILY_H = 30; // hours (matches the health check)

// Hours between two times that fall inside the daytime window (UTC).
export function daytimeHoursBetween(fromMs: number, toMs: number): number {
  if (!(toMs > fromMs)) return 0;
  let total = 0;
  for (let day = Math.floor(fromMs / DAY) * DAY; day < toMs; day += DAY) {
    const start = Math.max(fromMs, day + DAY_START_MIN * MIN);
    const end = Math.min(toMs, day + DAY_END_MIN * MIN);
    if (end > start) total += end - start;
  }
  return total / 3_600_000;
}

export function isSyncStale(tier: string, lastRunMs: number, nowMs: number): boolean {
  if (tier === "daily") return nowMs - lastRunMs > STALE_DAILY_H * 3_600_000;
  return daytimeHoursBetween(lastRunMs, nowMs) > STALE_HOURLY_H;
}
