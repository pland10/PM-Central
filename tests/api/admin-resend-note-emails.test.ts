import { NextRequest, NextResponse } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const can = vi.fn((_area: string) => true);
vi.mock("@/lib/access/access", () => ({ apiGuard: vi.fn(async () => null), getAccess: vi.fn(async () => ({ can })) }));
vi.mock("@/lib/auth/supabase-server", () => ({ getCurrentUser: vi.fn(async () => ({ email: "Paul@pmi.com" })) }));
vi.mock("@/lib/note-reply-send", () => ({ noteReplyDomain: vi.fn(() => "reply.example.com") }));
vi.mock("@/lib/note-resend", async () => {
  const actual = await vi.importActual<typeof import("@/lib/note-resend")>("@/lib/note-resend");
  return { ...actual, listEmailedNotes: vi.fn(), resendNoteTo: vi.fn(async () => ({ ok: true })) };
});

import { apiGuard } from "@/lib/access/access";
import { listEmailedNotes, resendNoteTo, type EmailedNote } from "@/lib/note-resend";
import { GET, POST } from "@/app/api/admin/resend-note-emails/route";

const note = (o: Partial<EmailedNote>): EmailedNote => ({
  kind: "wo",
  id: 1,
  ref: { woId: "ls-1", woNumber: "100412" },
  body: "Please check the leak under the sink",
  bodyHtml: null,
  authorName: "Jasper",
  authorEmail: "jasper@pmi.com",
  emailedTo: "paul@pmi.com",
  emailedAt: "2026-12-07T12:31:18.000Z",
  ...o,
});
const NOTES = [
  note({}),
  note({ id: 2, emailedTo: "pam@pmi.com" }), // not to me
  note({ kind: "txn", id: 3, ref: { transactionId: "t1" } }),
];
const URL_ = "https://app.example.com/api/admin/resend-note-emails";

beforeEach(() => {
  vi.mocked(listEmailedNotes).mockResolvedValue(NOTES);
  can.mockImplementation(() => true);
});
afterEach(() => vi.clearAllMocks());

describe("Admin → Resend note emails", () => {
  it("lists the day's note emails that went to me (New York day)", async () => {
    const res = await GET(new NextRequest(`${URL_}?date=2026-12-07`));
    const d = await res.json();
    expect(apiGuard).toHaveBeenCalledWith(["admin", "edit"]);
    expect(listEmailedNotes).toHaveBeenCalledWith("2026-12-07T05:00:00.000Z", "2026-12-08T05:00:00.000Z");
    expect(d.replyOn).toBe(true);
    expect(d.notes.map((n: { kind: string; id: number }) => `${n.kind}:${n.id}`)).toEqual(["wo:1", "txn:3"]);
    expect(d.notes[0]).toMatchObject({ label: "WO #100412", author: "Jasper", snippet: "Please check the leak under the sink" });
  });

  it("leaves out sections I can't see", async () => {
    can.mockImplementation((area: string) => area !== "accounting");
    const d = await (await GET(new NextRequest(`${URL_}?date=2026-12-07`))).json();
    expect(d.notes.map((n: { kind: string }) => n.kind)).toEqual(["wo"]);
  });

  it("re-sends the picked notes to me only", async () => {
    const res = await POST(
      new NextRequest(URL_, { method: "POST", body: JSON.stringify({ date: "2026-12-07", items: [{ kind: "wo", id: 1 }, { kind: "txn", id: 3 }] }) })
    );
    expect(await res.json()).toEqual({ sent: 2, failed: [] });
    expect(resendNoteTo).toHaveBeenCalledWith(NOTES[0], "paul@pmi.com", "https://app.example.com");
  });

  it("won't re-send a note that wasn't emailed to me", async () => {
    const d = await (
      await POST(new NextRequest(URL_, { method: "POST", body: JSON.stringify({ date: "2026-12-07", items: [{ kind: "wo", id: 2 }] }) }))
    ).json();
    expect(d).toEqual({ sent: 0, failed: [{ kind: "wo", id: 2, error: "Not found." }] });
    expect(resendNoteTo).not.toHaveBeenCalled();
  });

  it("stops at the first failure caused by reply-by-email being off", async () => {
    vi.mocked(resendNoteTo).mockResolvedValue({ ok: false, error: "Reply-by-email isn't on yet" });
    const d = await (
      await POST(
        new NextRequest(URL_, { method: "POST", body: JSON.stringify({ date: "2026-12-07", items: [{ kind: "wo", id: 1 }, { kind: "txn", id: 3 }] }) })
      )
    ).json();
    expect(resendNoteTo).toHaveBeenCalledTimes(1);
    expect(d.sent).toBe(0);
    expect(d.failed[0].error).toMatch(/reply-by-email/i);
  });

  it("is admin only", async () => {
    vi.mocked(apiGuard).mockResolvedValueOnce(NextResponse.json({ error: "no" }, { status: 403 }));
    expect((await GET(new NextRequest(`${URL_}?date=2026-12-07`))).status).toBe(403);
  });
});
