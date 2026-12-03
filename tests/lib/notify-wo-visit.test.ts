import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/notification-prefs-db", () => ({ hasCategory: vi.fn() }));
vi.mock("@/lib/push-send", () => ({ sendPushToUser: vi.fn(async () => ({ sent: 1, pruned: 0 })) }));

import { hasCategory } from "@/lib/notification-prefs-db";
import { sendPushToUser } from "@/lib/push-send";
import { notifyVisitPeople } from "@/lib/notify-wo-visit";
import type { Visit } from "@/lib/wo-visits";

const visit = (o: Partial<Visit> = {}): Visit => ({
  id: 7,
  woId: "wo-1",
  woNumber: "102",
  assignees: ["ari@pmi.com", "pam@pmi.com"],
  startAt: "2026-12-04T14:00:00.000Z",
  endAt: "2026-12-04T16:00:00.000Z",
  note: "",
  createdBy: "dispatch@pmi.com",
  ...o,
});
const pushedTo = () => vi.mocked(sendPushToUser).mock.calls.map((c) => c[1]);

beforeEach(() => vi.mocked(hasCategory).mockResolvedValue(true));
afterEach(() => vi.clearAllMocks());

describe("notifyVisitPeople", () => {
  it("new visit: tells everyone on it, with the WO number and New York time", async () => {
    const r = await notifyVisitPeople({ visit: visit(), before: null, byEmail: "dispatch@pmi.com" });
    expect(r.notified).toEqual(["ari@pmi.com", "pam@pmi.com"]);
    expect(hasCategory).toHaveBeenCalledWith("ari@pmi.com", "wo_assigned");
    const [, , payload] = vi.mocked(sendPushToUser).mock.calls[0];
    expect(payload.title).toBe("You're scheduled: WO #102");
    expect(payload.body).toBe("Fri, Dec 4 · 9:00 AM – 11:00 AM");
    expect(payload.url).toBe("/maintenance");
  });

  it("not the person who scheduled it, and not people who haven't opted in", async () => {
    vi.mocked(hasCategory).mockImplementation(async (e) => e !== "pam@pmi.com");
    const r = await notifyVisitPeople({ visit: visit(), before: null, byEmail: "ARI@pmi.com" });
    expect(r.notified).toEqual([]);
    expect(sendPushToUser).not.toHaveBeenCalled();
  });

  it("edit: newly added people are told they're scheduled; the rest only if the time changed", async () => {
    const before = visit({ assignees: ["ari@pmi.com"] });
    await notifyVisitPeople({ visit: visit(), before, byEmail: "dispatch@pmi.com" });
    expect(pushedTo()).toEqual(["pam@pmi.com"]); // same time → Ari isn't bothered

    vi.clearAllMocks();
    vi.mocked(hasCategory).mockResolvedValue(true);
    const moved = visit({ startAt: "2026-12-05T14:00:00.000Z", endAt: "2026-12-05T15:00:00.000Z" });
    await notifyVisitPeople({ visit: moved, before: visit(), byEmail: "dispatch@pmi.com" });
    expect(pushedTo()).toEqual(["ari@pmi.com", "pam@pmi.com"]);
    expect(vi.mocked(sendPushToUser).mock.calls[0][2].title).toBe("Visit moved: WO #102");
  });

  it("never throws (a push failure can't break the save)", async () => {
    vi.mocked(sendPushToUser).mockRejectedValue(new Error("boom"));
    await expect(notifyVisitPeople({ visit: visit(), before: null, byEmail: null })).resolves.toEqual({ notified: [] });
  });
});
