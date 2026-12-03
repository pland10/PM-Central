import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/access/access", () => ({ apiGuard: vi.fn(async () => null) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "dispatch@pmi.com" })) }));
vi.mock("@/lib/created-work-orders", () => ({ resolveWorkOrderId: vi.fn(async (_p: unknown, id: string) => id) }));
vi.mock("@/lib/wo-visits-db", () => ({
  assignableStaff: vi.fn(async () => [
    { email: "ari@pmi.com", name: "Ari" },
    { email: "pam@pmi.com", name: "Pam" },
  ]),
  listVisits: vi.fn(async () => []),
  listUpcomingVisits: vi.fn(async () => [
    { id: 1, woId: "wo-1", woNumber: "1", assignees: ["ari@pmi.com"], startAt: "2099-01-02T14:00:00.000Z", endAt: "2099-01-02T15:00:00.000Z", note: "", createdBy: "" },
  ]),
  createVisit: vi.fn(async (v: Record<string, unknown>) => ({ id: 1, ...v })),
  updateVisit: vi.fn(async (id: number, v: Record<string, unknown>) => ({ id, ...v })),
  deleteVisit: vi.fn(async () => true),
  getVisit: vi.fn(async (id: number) => ({ id, woId: "wo-1", woNumber: "100412", assignees: ["ari@pmi.com"], startAt: "x", endAt: "y", note: "", createdBy: "" })),
}));
vi.mock("@/lib/notify-wo-visit", () => ({ notifyVisitPeople: vi.fn(async () => ({ notified: [] })) }));

import { apiGuard } from "@/lib/access/access";
import { resolveWorkOrderId } from "@/lib/created-work-orders";
import * as db from "@/lib/wo-visits-db";
import { notifyVisitPeople } from "@/lib/notify-wo-visit";
import { DELETE, GET, PATCH, POST } from "@/app/api/work-orders/visits/route";

const URL_ = "https://pmilighthouse.app/api/work-orders/visits";
const req = (method: string, body?: unknown, qs = "") =>
  new NextRequest(URL_ + qs, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ok = { woId: "wo-1", woNumber: "100412", assignees: ["ari@pmi.com", "PAM@pmi.com"], date: "2026-12-04", start: "09:00", end: "11:00", note: "" };

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("/api/work-orders/visits", () => {
  it("lists a week's visits (New York dates → UTC range) with view access", async () => {
    const res = await GET(req("GET", undefined, "?from=2026-11-30&to=2026-12-07"));
    expect(res.status).toBe(200);
    expect(apiGuard).toHaveBeenCalledWith(["maintenance.schedule", "view"]);
    expect(db.listVisits).toHaveBeenCalledWith("2026-11-30T05:00:00.000Z", "2026-12-07T05:00:00.000Z");
  });

  it("gives each work order's next visit (the Scheduled column)", async () => {
    const res = await GET(req("GET", undefined, "?upcoming=1"));
    expect(res.status).toBe(200);
    expect(apiGuard).toHaveBeenCalledWith(["maintenance.schedule", "view"]);
    expect((await res.json()).next["wo-1"]).toMatchObject({ startAt: "2099-01-02T14:00:00.000Z", more: 0 });
  });

  it("rejects a bad or huge range", async () => {
    expect((await GET(req("GET", undefined, "?from=x&to=2026-12-07"))).status).toBe(400);
    expect((await GET(req("GET", undefined, "?from=2026-01-01&to=2026-12-07"))).status).toBe(400);
  });

  it("schedules a work order for several people with edit access", async () => {
    const res = await POST(req("POST", ok));
    expect(res.status).toBe(200);
    expect(apiGuard).toHaveBeenCalledWith(["maintenance.schedule", "edit"]);
    expect(db.createVisit).toHaveBeenCalledWith(
      {
        woId: "wo-1",
        woNumber: "100412",
        assignees: ["ari@pmi.com", "pam@pmi.com"],
        startAt: "2026-12-04T14:00:00.000Z",
        endAt: "2026-12-04T16:00:00.000Z",
        note: "",
      },
      "dispatch@pmi.com"
    );
  });

  it("alerts the people on a new visit, and on an edit passes what it was before", async () => {
    await POST(req("POST", ok));
    expect(notifyVisitPeople).toHaveBeenCalledWith({
      visit: expect.objectContaining({ id: 1, woNumber: "100412" }),
      before: null,
      byEmail: "dispatch@pmi.com",
    });
    vi.mocked(notifyVisitPeople).mockClear();
    await PATCH(req("PATCH", { ...ok, id: 7 }));
    expect(notifyVisitPeople).toHaveBeenCalledWith({
      visit: expect.objectContaining({ id: 7 }),
      before: expect.objectContaining({ id: 7, assignees: ["ari@pmi.com"] }),
      byEmail: "dispatch@pmi.com",
    });
  });

  it("says why a schedule can't be saved", async () => {
    const res = await POST(req("POST", { ...ok, assignees: ["stranger@x.com"] }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Pick people from the list.");
    expect(db.createVisit).not.toHaveBeenCalled();
  });

  it("404s an unknown work order", async () => {
    vi.mocked(resolveWorkOrderId).mockResolvedValueOnce(null);
    expect((await POST(req("POST", ok))).status).toBe(404);
  });

  it("updates and removes a visit", async () => {
    expect((await PATCH(req("PATCH", { ...ok, id: 7 }))).status).toBe(200);
    expect(db.updateVisit).toHaveBeenCalledWith(7, expect.objectContaining({ woId: "wo-1" }));
    vi.mocked(db.updateVisit).mockResolvedValueOnce(null);
    expect((await PATCH(req("PATCH", { ...ok, id: 8 }))).status).toBe(404);
    expect((await DELETE(req("DELETE", undefined, "?id=7"))).status).toBe(200);
    expect(db.deleteVisit).toHaveBeenCalledWith(7);
    expect((await DELETE(req("DELETE", undefined, "?id=abc"))).status).toBe(400);
  });

  it("view-only people can't change the calendar", async () => {
    vi.mocked(apiGuard).mockImplementation(async (...needs) =>
      needs[0]?.[1] === "edit" ? NextResponse.json({ error: "no" }, { status: 403 }) : null
    );
    expect((await GET(req("GET", undefined, "?from=2026-11-30&to=2026-12-07"))).status).toBe(200);
    expect((await POST(req("POST", ok))).status).toBe(403);
    expect((await PATCH(req("PATCH", { ...ok, id: 7 }))).status).toBe(403);
    expect((await DELETE(req("DELETE", undefined, "?id=7"))).status).toBe(403);
    expect(db.createVisit).not.toHaveBeenCalled();
    expect(db.deleteVisit).not.toHaveBeenCalled();
  });
});
