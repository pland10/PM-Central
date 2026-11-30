import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/accounting", () => ({ fetchManagementDraws: vi.fn() }));
vi.mock("@/lib/payout-batches", () => ({ batchedPayoutIds: vi.fn() }));
vi.mock("@/lib/notification-prefs-db", () => ({ emailsForCategory: vi.fn(async () => ["pam@pmi.com", "tech@pmi.com"]) }));
vi.mock("@/lib/push-send", () => ({ sendPushToUser: vi.fn() }));
vi.mock("@/lib/sync-status", () => ({ getSyncStatusMap: vi.fn() }));
vi.mock("@/lib/work-orders-dashboard", () => ({ attentionList: vi.fn(), workOrderAlerts: vi.fn() }));
vi.mock("@/lib/access/who-can", () => ({ emailsWithAccess: vi.fn() }));

import { emailsWithAccess } from "@/lib/access/who-can";
import { livePushAlertDeps } from "@/lib/push-alerts-live";

afterEach(() => vi.clearAllMocks());

describe("push alert recipients — Admin → Access", () => {
  it("NSF alerts only reach people who may see tenant money (once enforced)", async () => {
    vi.mocked(emailsWithAccess).mockResolvedValue(new Set(["pam@pmi.com"]));
    expect(await livePushAlertDeps().recipientsFor("payment_nsf")).toEqual(["pam@pmi.com"]);
    expect(emailsWithAccess).toHaveBeenCalledWith("data.tenantMoney");
  });

  it("enforcement off: unchanged", async () => {
    vi.mocked(emailsWithAccess).mockResolvedValue(null);
    expect(await livePushAlertDeps().recipientsFor("payment_nsf")).toEqual(["pam@pmi.com", "tech@pmi.com"]);
  });

  it("other categories aren't filtered", async () => {
    expect(await livePushAlertDeps().recipientsFor("wo_new")).toEqual(["pam@pmi.com", "tech@pmi.com"]);
    expect(emailsWithAccess).not.toHaveBeenCalled();
  });
});
