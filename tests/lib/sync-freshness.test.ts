import { describe, expect, it } from "vitest";
import { daytimeHoursBetween, isSyncStale } from "@/lib/sync-freshness";

const t = (iso: string) => Date.parse(iso);

describe("sync freshness (push alerts)", () => {
  it("the overnight pause (23:05 → 11:05 UTC) doesn't count", () => {
    expect(daytimeHoursBetween(t("2026-12-05T03:05:00Z"), t("2026-12-05T11:02:00Z"))).toBe(0);
    expect(daytimeHoursBetween(t("2026-12-04T21:05:00Z"), t("2026-12-05T13:05:00Z"))).toBe(4); // 2h + 2h
    expect(daytimeHoursBetween(t("2026-12-05T13:05:00Z"), t("2026-12-05T19:05:00Z"))).toBe(6);
  });

  it("no false alarm the morning after the overnight run (the Dec 5 alert)", () => {
    expect(isSyncStale("hourly", t("2026-12-05T03:07:00Z"), t("2026-12-05T11:02:00Z"))).toBe(false);
  });

  it("an hourly sync is stale after 6 daytime hours without a run", () => {
    expect(isSyncStale("hourly", t("2026-12-05T13:05:00Z"), t("2026-12-05T19:04:00Z"))).toBe(false);
    expect(isSyncStale("hourly", t("2026-12-05T13:05:00Z"), t("2026-12-05T19:10:00Z"))).toBe(true);
    // Missed the evening and overnight runs: stale by mid-morning.
    expect(isSyncStale("hourly", t("2026-12-04T21:05:00Z"), t("2026-12-05T15:10:00Z"))).toBe(true);
  });

  it("a daily sync is stale after 30 hours, overnight included", () => {
    expect(isSyncStale("daily", t("2026-12-04T09:00:00Z"), t("2026-12-05T14:00:00Z"))).toBe(false);
    expect(isSyncStale("daily", t("2026-12-04T09:00:00Z"), t("2026-12-05T15:30:00Z"))).toBe(true);
  });
});
