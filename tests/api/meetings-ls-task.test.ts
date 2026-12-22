import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/access/access", () => ({ apiGuard: vi.fn(async () => null) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "paul@pmi.com", name: "Paul" })) }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    property: {
      findUnique: vi.fn(async () => ({ name: null, street1: "12 Oak Ave", street2: null, city: "Huntington", state: "NY", zip: "11743" })),
    },
  },
}));
vi.mock("@/lib/ls-todo-api", () => ({ listLsUsers: vi.fn(async () => [{ id: "u1", name: "Pam" }]) }));
vi.mock("@/lib/ls-task-queue-db", () => ({
  enqueueLsTask: vi.fn(async (t: Record<string, unknown>) => ({ id: 1, ...t })),
  findWaitingDuplicate: vi.fn(async () => null),
  listLsTasks: vi.fn(async () => ({ pending: [{ id: 1 }], done: [] })),
  setLsTaskDone: vi.fn(async (id: number) => ({ id })),
  updateLsTask: vi.fn(async (id: number, t: Record<string, unknown>) => ({ id, ...t })),
  deleteLsTask: vi.fn(async () => {}),
}));

import { apiGuard } from "@/lib/access/access";
import * as q from "@/lib/ls-task-queue-db";
import { DELETE, GET, PATCH, POST } from "@/app/api/meetings/ls-task/route";

const req = (method: string, body?: unknown, qs = "") =>
  new NextRequest(`https://x/api/meetings/ls-task${qs}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const ok = { propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P1", what: "Fix gutter", meetingDate: "2026-12-07", linkTo: "tenant" };

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("/api/meetings/ls-task", () => {
  it("lists who can be assigned, and the waiting list", async () => {
    expect((await (await GET(req("GET"))).json()).users).toEqual([{ id: "u1", name: "Pam" }]);
    expect(apiGuard).toHaveBeenCalledWith(["meetings", "view"]);
    expect(await (await GET(req("GET", undefined, "?queue=1"))).json()).toEqual({ pending: [{ id: 1 }], done: [] });
  });

  it("saves the task to the waiting list — no LeadSimple process", async () => {
    const res = await POST(req("POST", ok));
    expect(res.status).toBe(200);
    expect(apiGuard).toHaveBeenCalledWith(["meetings", "edit"]);
    expect(q.enqueueLsTask).toHaveBeenCalledWith({
      propertyId: "p1",
      propertyLabel: "12 Oak Ave",
      propertyAddress: "12 Oak Ave, Huntington, NY 11743",
      what: "Fix gutter",
      assigneeId: "u1",
      assigneeName: "Pam",
      dueDate: "2026-12-10",
      priority: "P1",
      linkTo: "tenant",
      meetingDate: "2026-12-07",
      createdBy: "Paul",
    });
  });

  it("won't queue the same task twice while one is still waiting (same house, person, text)", async () => {
    vi.mocked(q.findWaitingDuplicate).mockResolvedValueOnce({ id: 9, dueDate: "2026-12-28" } as never);
    const res = await POST(req("POST", { ...ok, what: "  Fix gutter " }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/already waiting.*Dec 28/i);
    expect(q.findWaitingDuplicate).toHaveBeenCalledWith("p1", "u1", "Fix gutter");
    expect(q.enqueueLsTask).not.toHaveBeenCalled();
  });

  it("says what's missing", async () => {
    const res = await POST(req("POST", { ...ok, userId: "nobody" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Pick who it's for.");
    expect(q.enqueueLsTask).not.toHaveBeenCalled();
  });

  it("marks a task done / not done, and removes one", async () => {
    expect((await PATCH(req("PATCH", { id: 1, done: true }))).status).toBe(200);
    expect(q.setLsTaskDone).toHaveBeenCalledWith(1, true, "Paul");
    expect((await DELETE(req("DELETE", undefined, "?id=1"))).status).toBe(200);
    expect(q.deleteLsTask).toHaveBeenCalledWith(1);
  });

  it("edits a waiting task (person, date, priority, text, link)", async () => {
    const res = await PATCH(req("PATCH", { id: 4, userId: "u1", date: "2026-12-11", priority: "P2", what: " New text ", linkTo: "none" }));
    expect(res.status).toBe(200);
    expect(q.updateLsTask).toHaveBeenCalledWith(4, {
      what: "New text",
      assigneeId: "u1",
      assigneeName: "Pam",
      dueDate: "2026-12-11",
      priority: "P2",
      linkTo: "none",
    });
    expect(q.setLsTaskDone).not.toHaveBeenCalled();
    const bad = await PATCH(req("PATCH", { id: 4, userId: "zz", date: "2026-12-11", priority: "P2", what: "x" }));
    expect(bad.status).toBe(400);
    vi.mocked(q.updateLsTask).mockResolvedValueOnce(null);
    expect((await PATCH(req("PATCH", { id: 4, userId: "u1", date: "2026-12-11", priority: "P2", what: "x" }))).status).toBe(409);
  });

  it("view-only people can't add or change", async () => {
    vi.mocked(apiGuard).mockImplementation(async (...needs) => (needs[0]?.[1] === "edit" ? NextResponse.json({ error: "no" }, { status: 403 }) : null));
    expect((await POST(req("POST", ok))).status).toBe(403);
    expect((await PATCH(req("PATCH", { id: 1, done: true }))).status).toBe(403);
    expect((await DELETE(req("DELETE", undefined, "?id=1"))).status).toBe(403);
    expect(q.enqueueLsTask).not.toHaveBeenCalled();
  });
});
