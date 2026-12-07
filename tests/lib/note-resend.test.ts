import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/note-reply-send", () => ({ noteReplyTo: vi.fn(async () => "reply+tok@reply.example.com") }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/work-order-note-target", () => ({
  resolveWorkOrder: vi.fn(async (id: string) => ({
    id,
    wo: { wo_number: "100412", title: "Leak", name: null, property_address: "12 Oak Ave", link: "https://ls/x", assignee_name: null },
  })),
}));
vi.mock("@/lib/transaction-notes-db", () => ({
  transactionForNote: vi.fn(async () => ({ date: "2026-12-05", merchant: "Home Depot", account: "Card", amount: 42, property: "12 Oak Ave" })),
}));
vi.mock("@/lib/note-reply-kinds", () => ({
  REPLY_KINDS: {
    wo: { area: "maintenance", mail: vi.fn((c: Record<string, unknown>) => ({ subject: `Note on WO #${c.number}`, html: "<p>x</p>" })) },
    txn: { area: "accounting", mail: vi.fn(() => ({ subject: "Note on a transaction", html: "<p>y</p>" })) },
    draw: { area: "accounting", mail: vi.fn(() => ({ subject: "Note on draws", html: "<p>z</p>" })) },
  },
}));

import { noteReplyTo } from "@/lib/note-reply-send";
import { sendEmail } from "@/lib/email";
import { isRecipient, recipientsOf, resendNoteTo, type EmailedNote } from "@/lib/note-resend";

const woNote: EmailedNote = {
  kind: "wo",
  id: 5,
  ref: { woId: "ls-1", woNumber: "100412" },
  body: "Please check the leak",
  bodyHtml: null,
  authorName: "Jasper",
  authorEmail: "jasper@pmi.com",
  emailedTo: "paul@pmi.com, Pam@pmi.com",
  emailedAt: "2026-12-07T12:31:18.000Z",
};

beforeEach(() => {
  vi.mocked(noteReplyTo).mockResolvedValue("reply+tok@reply.example.com");
  vi.mocked(sendEmail).mockResolvedValue({ ok: true });
});
afterEach(() => vi.clearAllMocks());

describe("recipients", () => {
  it("reads the saved 'emailed to' list, any case", () => {
    expect(recipientsOf("paul@pmi.com, Pam@pmi.com")).toEqual(["paul@pmi.com", "pam@pmi.com"]);
    expect(recipientsOf(null)).toEqual([]);
    expect(isRecipient("paul@pmi.com, Pam@pmi.com", "PAM@pmi.com")).toBe(true);
    expect(isRecipient("paul@pmi.com", "pam@pmi.com")).toBe(false);
  });
});

describe("resendNoteTo", () => {
  it("sends the note again to just the viewer, with a reply-by-email address for its thread", async () => {
    const r = await resendNoteTo(woNote, "Paul@pmi.com", "https://app.example.com");
    expect(r).toEqual({ ok: true });
    expect(noteReplyTo).toHaveBeenCalledWith({
      kind: "wo",
      thread: { woId: "ls-1", woNumber: "100412" },
      context: expect.objectContaining({ number: "100412", issue: "Leak", property: "12 Oak Ave", appUrl: "https://app.example.com/maintenance" }),
      // Everyone on the original email stays on the thread, so a reply reaches them too.
      participants: ["jasper@pmi.com", "paul@pmi.com", "pam@pmi.com"],
    });
    expect(sendEmail).toHaveBeenCalledWith({
      to: ["paul@pmi.com"],
      subject: "Note on WO #100412",
      html: "<p>x</p>",
      replyTo: "reply+tok@reply.example.com",
    });
  });

  it("transaction notes use the transaction's details", async () => {
    await resendNoteTo(
      { ...woNote, kind: "txn", id: 9, ref: { transactionId: "t1" } },
      "paul@pmi.com",
      "https://app.example.com"
    );
    expect(noteReplyTo).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "txn", thread: { transactionId: "t1" }, context: expect.objectContaining({ merchant: "Home Depot" }) })
    );
  });

  it("won't send without reply-by-email switched on (it would just repeat the old email)", async () => {
    vi.mocked(noteReplyTo).mockResolvedValue(null);
    const r = await resendNoteTo(woNote, "paul@pmi.com", "https://app.example.com");
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/reply-by-email/i) });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("reports a send failure", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, status: 502, error: "boom" });
    expect(await resendNoteTo(woNote, "paul@pmi.com", "https://x")).toEqual({ ok: false, error: "boom" });
  });
});
