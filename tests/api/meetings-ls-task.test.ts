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
vi.mock("@/lib/ls-todo-api", () => ({
  listLsUsers: vi.fn(async () => [{ id: "u1", name: "Pam" }]),
  createTodoTask: vi.fn(async () => ({ ok: true, id: "pr1", link: "https://ls/pr1" })),
}));

import { apiGuard } from "@/lib/access/access";
import { createTodoTask } from "@/lib/ls-todo-api";
import { GET, POST } from "@/app/api/meetings/ls-task/route";

const post = (b: unknown) => POST(new NextRequest("https://x/api/meetings/ls-task", { method: "POST", body: JSON.stringify(b) }));
const ok = { propertyId: "p1", userId: "u1", date: "2026-12-10", priority: "P1", what: "Fix gutter", meetingDate: "2026-12-07" };

beforeEach(() => vi.mocked(apiGuard).mockResolvedValue(null));
afterEach(() => vi.clearAllMocks());

describe("/api/meetings/ls-task", () => {
  it("lists who can be assigned (meeting viewers)", async () => {
    const d = await (await GET()).json();
    expect(apiGuard).toHaveBeenCalledWith(["meetings", "view"]);
    expect(d.users).toEqual([{ id: "u1", name: "Pam" }]);
  });

  it("creates the ToDo Task for the property (meeting editors)", async () => {
    const res = await post(ok);
    expect(res.status).toBe(200);
    expect(apiGuard).toHaveBeenCalledWith(["meetings", "edit"]);
    expect(createTodoTask).toHaveBeenCalledWith({
      name: "[P1] 12 Oak Ave — Fix gutter",
      comments: expect.stringContaining("Property: 12 Oak Ave"),
      userId: "u1",
      date: "2026-12-10",
    });
    expect(await res.json()).toEqual({ ok: true, link: "https://ls/pr1" });
  });

  it("says what's missing", async () => {
    const res = await post({ ...ok, userId: "nobody" });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Pick who it's for.");
    expect(createTodoTask).not.toHaveBeenCalled();
  });

  it("passes on a LeadSimple failure", async () => {
    vi.mocked(createTodoTask).mockResolvedValueOnce({ ok: false, error: "LeadSimple didn't create it (HTTP 500)." });
    const res = await post(ok);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/HTTP 500/);
  });

  it("view-only people can't create", async () => {
    vi.mocked(apiGuard).mockImplementation(async (...needs) => (needs[0]?.[1] === "edit" ? NextResponse.json({ error: "no" }, { status: 403 }) : null));
    expect((await post(ok)).status).toBe(403);
    expect(createTodoTask).not.toHaveBeenCalled();
  });
});
