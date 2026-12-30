import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/rent-deposit-db", () => ({
  claimRentNotice: vi.fn(),
  getRentDepositRecipients: vi.fn(),
}));
vi.mock("@/lib/transaction-notes-db", () => ({
  transactionForNote: vi.fn(),
  addTransactionNote: vi.fn(),
  markTransactionNoteEmailed: vi.fn(),
}));
vi.mock("@/lib/email", () => ({ sendEmail: vi.fn() }));

import * as db from "@/lib/rent-deposit-db";
import * as notes from "@/lib/transaction-notes-db";
import { sendEmail } from "@/lib/email";
import { sendRentNotice } from "@/lib/rent-deposit-notice";

const txn = { date: "2026-12-01", merchant: "Deposit", account: "Trust", amount: -2500, property: "1 Main St · Huntington" };
const added = { id: 9, body: "", authorName: "PM Central", authorEmail: "", createdAt: "2026-12-02T00:00:00Z", editedAt: null, emailedTo: null };

beforeEach(() => {
  vi.mocked(db.claimRentNotice).mockResolvedValue("rent");
  vi.mocked(db.getRentDepositRecipients).mockResolvedValue(["jr@pmi.com", "pam@pmi.com"]);
  vi.mocked(notes.transactionForNote).mockResolvedValue(txn);
  vi.mocked(notes.addTransactionNote).mockImplementation(async (n) => ({ ...added, body: n.body }));
  vi.mocked(sendEmail).mockResolvedValue({ ok: true, id: "e1" });
});
afterEach(() => vi.clearAllMocks());

describe("sendRentNotice", () => {
  it("adds the Rent note and emails it to the chosen people", async () => {
    const note = await sendRentNotice("t1", "https://pmilighthouse.app", { email: "paul@pmi.com" });
    expect(notes.addTransactionNote).toHaveBeenCalledWith({
      transactionId: "t1",
      body: "Rent was deposited for 1 Main St · Huntington ($2,500.00 on Dec 1).",
      authorEmail: "",
      authorName: "PM Central",
    });
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toEqual(["jr@pmi.com", "pam@pmi.com"]);
    expect(mail.subject).toBe("Rent deposited · 1 Main St · Huntington · $2,500.00");
    expect(mail.html).toContain("Rent was deposited for 1 Main St");
    expect(mail.replyTo).toBe("paul@pmi.com");
    expect(notes.markTransactionNoteEmailed).toHaveBeenCalledWith(9, "jr@pmi.com, pam@pmi.com");
    expect(note?.emailedTo).toBe("jr@pmi.com, pam@pmi.com");
  });

  it("does nothing once already sent, or before the row is Rent with a property", async () => {
    vi.mocked(db.claimRentNotice).mockResolvedValue(null);
    expect(await sendRentNotice("t1", "https://x", null)).toBeNull();
    expect(notes.addTransactionNote).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("still adds the note when nobody is set up to get the email", async () => {
    vi.mocked(db.getRentDepositRecipients).mockResolvedValue([]);
    const note = await sendRentNotice("t1", "https://x", null);
    expect(note?.body).toMatch(/^Rent was deposited/);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps the note if the email fails", async () => {
    vi.mocked(sendEmail).mockResolvedValue({ ok: false, status: 502, error: "down" });
    const note = await sendRentNotice("t1", "https://x", null);
    expect(note?.emailedTo).toBeNull();
    expect(notes.markTransactionNoteEmailed).not.toHaveBeenCalled();
  });

  it("sends the same kind of note and email for an Owner Contribution", async () => {
    vi.mocked(db.claimRentNotice).mockResolvedValue("owner");
    const note = await sendRentNotice("t1", "https://pmilighthouse.app", { email: "paul@pmi.com" });
    expect(note?.body).toBe("Owner contribution was deposited for 1 Main St · Huntington ($2,500.00 on Dec 1).");
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toEqual(["jr@pmi.com", "pam@pmi.com"]);
    expect(mail.subject).toBe("Owner contribution deposited · 1 Main St · Huntington · $2,500.00");
  });

  it("sends the same kind of note and email for a Squatter Watch Management Fee", async () => {
    vi.mocked(db.claimRentNotice).mockResolvedValue("squatter");
    const note = await sendRentNotice("t1", "https://pmilighthouse.app", { email: "paul@pmi.com" });
    expect(note?.body).toBe("Squatter Watch management fee was deposited for 1 Main St · Huntington ($2,500.00 on Dec 1).");
    const mail = vi.mocked(sendEmail).mock.calls[0][0];
    expect(mail.to).toEqual(["jr@pmi.com", "pam@pmi.com"]);
    expect(mail.subject).toBe("Squatter Watch management fee deposited · 1 Main St · Huntington · $2,500.00");
  });
});
