import { NextRequest } from "next/server";
import { Webhook } from "standardwebhooks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/staff", () => ({ listStaff: vi.fn(), listAccountingStaff: vi.fn() }));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));
vi.mock("@/lib/access/who-can", () => ({ emailsWithAccess: vi.fn(async () => null) }));
vi.mock("@/lib/note-reply-db", () => ({
  getReplyThread: vi.fn(),
  claimInbound: vi.fn(),
  setInboundOutcome: vi.fn(),
  releaseInbound: vi.fn(),
  saveReplyThread: vi.fn(),
}));
vi.mock("@/lib/work-order-notes-db", () => ({ addNote: vi.fn(), markEmailed: vi.fn() }));
vi.mock("@/lib/transaction-notes-db", () => ({ addTransactionNote: vi.fn(), markTransactionNoteEmailed: vi.fn() }));
vi.mock("@/lib/owner-draw-notes-db", () => ({ addOwnerDrawNote: vi.fn(), markOwnerDrawNoteEmailed: vi.fn() }));
vi.mock("@/lib/photo-shrink", () => ({ shrinkPhoto: vi.fn() }));
const upload = vi.fn();
vi.mock("@/lib/inspections/supabase", () => ({
  INSPECTION_PHOTOS_BUCKET: "inspection-photos",
  getInspectionsDb: () => ({
    storage: { from: () => ({ upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://s.co/${p}` } }) }) },
  }),
}));

import { listAccountingStaff, listStaff } from "@/lib/staff";
import { sendEmail } from "@/lib/email";
import * as replyDb from "@/lib/note-reply-db";
import { addNote, markEmailed } from "@/lib/work-order-notes-db";
import { addTransactionNote } from "@/lib/transaction-notes-db";
import { emailsWithAccess } from "@/lib/access/who-can";
import { shrinkPhoto } from "@/lib/photo-shrink";
import { POST } from "@/app/api/webhooks/resend-inbound/route";

const SECRET = "whsec_" + Buffer.from("test-secret-test-secret-32bytes!").toString("base64");
const DOMAIN = "reply.pmilighthouse.app";
const TOKEN = "abcdefghijklmnopqrstuvwx";
const ADDR = `reply+${TOKEN}@${DOMAIN}`;

function signed(body: unknown, secret = SECRET) {
  const payload = JSON.stringify(body);
  const id = "msg_1";
  const ts = new Date();
  const sig = new Webhook(secret).sign(id, ts, payload);
  return new NextRequest("https://pmilighthouse.app/api/webhooks/resend-inbound", {
    method: "POST",
    headers: { "svix-id": id, "svix-timestamp": String(Math.floor(ts.getTime() / 1000)), "svix-signature": sig },
    body: payload,
  });
}
const received = (over: Record<string, unknown> = {}) => ({
  type: "email.received",
  created_at: "2026-12-07T15:00:00Z",
  data: { email_id: "em_1", from: "Paul Landman <paul@pmilighthouse.com>", to: [ADDR], cc: [], received_for: [ADDR], subject: "Re: x", ...over },
});

type Att = { id: string; filename: string | null; size: number; content_type: string; content_disposition: string | null; download_url: string };
let email: { text: string | null; html: string | null; headers: Record<string, string> | null; attachments?: Att[] };
let atts: Att[];
const att = (id: string, filename: string | null, content_type: string, size: number, inline = false): Att => ({
  id,
  filename,
  size,
  content_type,
  content_disposition: inline ? "inline" : "attachment",
  download_url: `https://cdn.resend.app/att/${id}`,
});
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  process.env.NOTE_REPLY_DOMAIN = DOMAIN;
  process.env.RESEND_API_KEY = "re_test";
  email = {
    text: "Yes, go ahead.\n\nOn Mon, Dec 7, 2026 at 9:02 AM PMI Lighthouse <x@y> wrote:\n> Owner approved?",
    html: null,
    headers: { "authentication-results": "mx; dkim=pass header.d=pmilighthouse.com; spf=pass" },
  };
  atts = [];
  fetchMock = vi.fn(async (url: string) => {
    if (url.endsWith("/attachments")) return { ok: true, status: 200, json: async () => ({ object: "list", has_more: false, data: atts }) };
    const a = atts.find((x) => x.download_url === url);
    if (a) return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(a.size).buffer };
    return { ok: true, status: 200, json: async () => ({ ...email, attachments: email.attachments ?? atts }) };
  });
  vi.mocked(shrinkPhoto).mockImplementation(async (buffer, contentType) => ({ buffer, contentType, shrunk: false }));
  upload.mockResolvedValue({ error: null });
  vi.stubGlobal("fetch", fetchMock);
  vi.mocked(listStaff).mockResolvedValue([
    { name: "Paul Landman", email: "paul@pmilighthouse.com" },
    { name: "Jasper Belen", email: "jasper@pmilighthouse.com" },
  ]);
  vi.mocked(listAccountingStaff).mockResolvedValue([{ name: "Paul Landman", email: "paul@pmilighthouse.com" }, { name: "Pam", email: "pam@pmilighthouse.com" }]);
  vi.mocked(replyDb.getReplyThread).mockResolvedValue({
    token: TOKEN,
    kind: "wo",
    thread: { woId: "ls-9", woNumber: "100480" },
    context: { number: "100480", issue: "Garage door", property: "109 Chase Rd", appUrl: "https://pmilighthouse.app/maintenance" },
    participants: ["jasper@pmilighthouse.com", "paul@pmilighthouse.com"],
    createdAt: new Date().toISOString(),
  });
  vi.mocked(emailsWithAccess).mockResolvedValue(null);
  vi.mocked(replyDb.claimInbound).mockResolvedValue(true);
  vi.mocked(addNote).mockResolvedValue({ id: 42 } as never);
  vi.mocked(addTransactionNote).mockResolvedValue({ id: 43 } as never);
  vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "e1" });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  delete process.env.RESEND_WEBHOOK_SECRET;
  delete process.env.NOTE_REPLY_DOMAIN;
});

describe("POST /api/webhooks/resend-inbound", () => {
  it("adds the reply to the thread as the sender and emails the others, keeping the reply address", async () => {
    const res = await POST(signed(received()));
    expect(res.status).toBe(200);
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.resend.com/emails/receiving/em_1");
    expect(addNote).toHaveBeenCalledWith({
      woId: "ls-9",
      woNumber: "100480",
      body: "Yes, go ahead.",
      bodyHtml: "<p>Yes, go ahead.</p>",
      authorEmail: "paul@pmilighthouse.com",
      authorName: "Paul Landman",
    });
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toEqual(["jasper@pmilighthouse.com"]);
    expect(mail.replyTo).toBe(ADDR);
    expect(mail.subject).toMatch(/^Re: Note on WO #100480/);
    expect(mail.html).toContain("Yes, go ahead.");
    expect(mail.html).toContain("Reply to this email to add your answer");
    expect(markEmailed).toHaveBeenCalledWith(42, "jasper@pmilighthouse.com");
  });

  it("rejects a bad signature and needs the secret", async () => {
    const other = "whsec_" + Buffer.from("another-secret-another-secret-32").toString("base64");
    expect((await POST(signed(received(), other))).status).toBe(401);
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect((await POST(signed(received()))).status).toBe(503);
    expect(addNote).not.toHaveBeenCalled();
  });

  it("ignores other event types and emails not to a reply address", async () => {
    expect((await POST(signed({ type: "email.delivered", data: { email_id: "x" } }))).status).toBe(200);
    await POST(signed(received({ to: ["someone@pmilighthouse.app"], received_for: ["someone@pmilighthouse.app"] })));
    expect(replyDb.getReplyThread).not.toHaveBeenCalled();
    expect(addNote).not.toHaveBeenCalled();
  });

  it("ignores senders who can't use those notes", async () => {
    const res = await POST(signed(received({ from: "stranger@gmail.com" })));
    expect(res.status).toBe(200);
    expect(addNote).not.toHaveBeenCalled();
    expect(replyDb.setInboundOutcome).toHaveBeenCalledWith("em_1", expect.stringMatching(/rejected/));
  });

  it("ignores a spoofed sender (SPF/DKIM/DMARC failed)", async () => {
    email.headers = { "Authentication-Results": "mx; dkim=fail; spf=fail; dmarc=fail" };
    await POST(signed(received()));
    expect(addNote).not.toHaveBeenCalled();
  });

  it("handles each email once", async () => {
    vi.mocked(replyDb.claimInbound).mockResolvedValue(false);
    expect((await POST(signed(received()))).status).toBe(200);
    expect(addNote).not.toHaveBeenCalled();
  });

  it("adds nothing for a reply with no new text", async () => {
    email.text = "\nOn Mon, X wrote:\n> old";
    await POST(signed(received()));
    expect(addNote).not.toHaveBeenCalled();
  });

  it("uses the HTML when there's no plain text", async () => {
    email.text = null;
    email.html = '<div>Approved <b>today</b></div><div class="gmail_quote"><div>On Mon, Dec 7, 2026 PMI wrote:</div><blockquote>old</blockquote></div>';
    await POST(signed(received()));
    expect(vi.mocked(addNote).mock.calls[0][0].body).toBe("Approved today");
  });

  it("asks Resend to retry (500) when fetching the email fails, freeing it to be handled again", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) });
    expect((await POST(signed(received()))).status).toBe(500);
    expect(replyDb.releaseInbound).toHaveBeenCalledWith("em_1");
    expect(addNote).not.toHaveBeenCalled();
  });

  it("adds Bank Transactions replies to that charge's notes (Accounting people only)", async () => {
    vi.mocked(replyDb.getReplyThread).mockResolvedValue({
      token: TOKEN,
      kind: "txn",
      thread: { transactionId: "t1" },
      context: { date: "2026-12-04", merchant: "Home Depot", account: "Card", amount: 27.06, property: "", appUrl: "https://pmilighthouse.app/accounting" },
      participants: ["pam@pmilighthouse.com", "paul@pmilighthouse.com"],
      createdAt: new Date().toISOString(),
    });
    await POST(signed(received()));
    expect(addTransactionNote).toHaveBeenCalledWith(expect.objectContaining({ transactionId: "t1", body: "Yes, go ahead." }));
    expect(vi.mocked(sendEmail).mock.calls[0][0].to).toEqual(["pam@pmilighthouse.com"]);

    vi.clearAllMocks();
    vi.mocked(replyDb.claimInbound).mockResolvedValue(true);
    vi.mocked(listAccountingStaff).mockResolvedValue([{ name: "Pam", email: "pam@pmilighthouse.com" }]);
    await POST(signed(received({ email_id: "em_2" }))); // Paul without Accounting access
    expect(addTransactionNote).not.toHaveBeenCalled();
  });

  it("only takes replies from people on the thread", async () => {
    vi.mocked(listStaff).mockResolvedValue([
      { name: "Paul Landman", email: "paul@pmilighthouse.com" },
      { name: "Meg", email: "meg@pmilighthouse.com" },
    ]);
    await POST(signed(received({ from: "meg@pmilighthouse.com" })));
    expect(addNote).not.toHaveBeenCalled();
  });

  it("rejects mail it can't verify: no Authentication-Results, or SPF from another domain only", async () => {
    email.headers = null;
    await POST(signed(received()));
    email.headers = { "authentication-results": "mx; spf=pass smtp.mailfrom=attacker.com" };
    await POST(signed(received({ email_id: "em_2" })));
    expect(addNote).not.toHaveBeenCalled();
  });

  it("needs edit access to that section once Access enforcement is on", async () => {
    vi.mocked(emailsWithAccess).mockResolvedValue(new Set(["jasper@pmilighthouse.com"]));
    await POST(signed(received()));
    expect(emailsWithAccess).toHaveBeenCalledWith("maintenance", "edit");
    expect(addNote).not.toHaveBeenCalled();

    vi.mocked(emailsWithAccess).mockResolvedValue(new Set(["paul@pmilighthouse.com"]));
    await POST(signed(received({ email_id: "em_2" })));
    expect(addNote).toHaveBeenCalled();
  });

  it("ignores replies to reply addresses older than 90 days", async () => {
    const t = await replyDb.getReplyThread(TOKEN);
    vi.mocked(replyDb.getReplyThread).mockResolvedValue({ ...t!, createdAt: "2026-01-01T00:00:00Z" });
    expect((await POST(signed(received()))).status).toBe(200);
    expect(addNote).not.toHaveBeenCalled();
  });

  it("never adds the note twice: a failure after saving it still answers 200 and keeps the claim", async () => {
    vi.mocked(markEmailed).mockRejectedValue(new Error("db blip"));
    expect((await POST(signed(received()))).status).toBe(200);
    expect(addNote).toHaveBeenCalledTimes(1);
    expect(replyDb.releaseInbound).not.toHaveBeenCalled();
  });
  describe("attachments", () => {
    const wo = () => vi.mocked(addNote).mock.calls[0][0];

    it("shows pictures in the note and links other files; skips tiny signature logos", async () => {
      email.text = "Here's the invoice and a photo.\n[image: IMG_1234.jpg]\n\nOn Mon, X wrote:\n> old";
      atts = [
        att("a1", "IMG_1234.jpg", "image/jpeg", 300_000, true),
        att("a2", "Invoice #55.pdf", "application/pdf", 80_000),
        att("a3", "logo.png", "image/png", 4_000, true),
      ];
      expect((await POST(signed(received()))).status).toBe(200);
      const n = wo();
      expect(n.body).toBe("Here's the invoice and a photo.\n[picture]\nAttachment: Invoice #55.pdf");
      expect(n.bodyHtml).toMatch(/^<p>Here's the invoice and a photo.<\/p><p><img src="https:\/\/s\.co\/notes\/[0-9a-f-]{36}\.jpg" alt="IMG_1234.jpg" \/><\/p>/);
      expect(n.bodyHtml).toMatch(/<a href="https:\/\/s\.co\/notes\/[0-9a-f-]{36}\/Invoice_55\.pdf"[^>]*>Invoice #55\.pdf<\/a>/);
      expect(upload).toHaveBeenCalledTimes(2);
      expect(upload.mock.calls.map((c) => c[2])).toContainEqual({ contentType: "application/pdf" });
      expect(fetchMock).not.toHaveBeenCalledWith("https://cdn.resend.app/att/a3");
      expect(vi.mocked(sendEmail).mock.calls[0][0].html).toContain("Invoice #55.pdf");
    });

    it("adds a reply that is only an attachment", async () => {
      email.text = "\nOn Mon, X wrote:\n> old";
      atts = [att("a1", "receipt.png", "image/png", 50_000)];
      await POST(signed(received()));
      expect(wo().body).toBe("[picture]");
      expect(wo().bodyHtml).toMatch(/^<p><img src="https:\/\/s\.co\/notes\//);
    });

    it("skips files over 15 MB, and stores risky types as plain downloads", async () => {
      atts = [att("a1", "huge.mov", "video/quicktime", 16 * 1024 * 1024), att("a2", "page.html", "text/html", 2_000)];
      await POST(signed(received()));
      expect(fetchMock).not.toHaveBeenCalledWith("https://cdn.resend.app/att/a1");
      expect(upload).toHaveBeenCalledTimes(1);
      expect(upload.mock.calls[0][2]).toEqual({ contentType: "application/octet-stream" });
      expect(wo().body).toBe("Yes, go ahead.\nAttachment: page.html");
    });

    it("files Accounting replies' attachments under accounting-notes", async () => {
      vi.mocked(replyDb.getReplyThread).mockResolvedValue({
        token: TOKEN,
        kind: "txn",
        thread: { transactionId: "t1" },
        context: { date: "2026-12-04", merchant: "Home Depot", account: "Card", amount: 27.06, property: "", appUrl: "https://pmilighthouse.app/accounting" },
        participants: ["pam@pmilighthouse.com", "paul@pmilighthouse.com"],
        createdAt: new Date().toISOString(),
      });
      atts = [att("a1", "receipt.jpg", "image/jpeg", 50_000)];
      await POST(signed(received()));
      expect(upload.mock.calls[0][0]).toMatch(/^accounting-notes\//);
    });

    it("still adds the text when an attachment can't be saved", async () => {
      atts = [att("a1", "receipt.jpg", "image/jpeg", 50_000)];
      upload.mockResolvedValue({ error: { message: "bucket down" } });
      await POST(signed(received()));
      expect(wo().body).toBe("Yes, go ahead.");
    });
  });
});

describe("resend-inbound route config", () => {
  it("has time to download and store attachments", async () => {
    const route = await import("@/app/api/webhooks/resend-inbound/route");
    expect(route.maxDuration).toBeGreaterThanOrEqual(60);
  });
});
