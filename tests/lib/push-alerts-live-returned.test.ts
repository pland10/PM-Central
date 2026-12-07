import { afterEach, describe, expect, it, vi } from "vitest";

const queryRaw = vi.fn(async () => [{ id: "rvpay_1", tenant: "T", property: "P", amount: "12.5" }]);
vi.mock("@/lib/prisma", () => ({ prisma: { $queryRaw: (...a: unknown[]) => queryRaw(...(a as [])) } }));
vi.mock("@/lib/notification-prefs-db", () => ({ emailsForCategory: vi.fn() }));
vi.mock("@/lib/push-send", () => ({ sendPushToUser: vi.fn() }));
vi.mock("@/lib/sync-status", () => ({ getSyncStatusMap: vi.fn() }));
vi.mock("@/lib/work-orders-dashboard", () => ({ attentionList: vi.fn(), workOrderAlerts: vi.fn() }));

import { livePushAlertDeps } from "@/lib/push-alerts-live";

afterEach(() => vi.clearAllMocks());

describe("livePushAlertDeps().returnedPayments (NSF alert)", () => {
  it("passes the day window as an integer — Postgres has no make_interval(days => bigint)", async () => {
    const rows = await livePushAlertDeps().returnedPayments();
    expect(rows).toEqual([{ id: "rvpay_1", tenant: "T", property: "P", amount: 12.5 }]);
    const sql = (queryRaw.mock.calls[0] as unknown as [{ sql: string }])[0].sql;
    expect(sql).toMatch(/make_interval\(days => \?::int\)|make_interval\(days => \$1::int\)/);
  });
});
