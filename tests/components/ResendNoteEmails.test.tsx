// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ResendNoteEmails } from "@/app/(app)/admin/resend-notes/ResendNoteEmails";

const notes = [
  { kind: "wo", id: 1, label: "WO #100412", author: "Jasper", emailedAt: "2026-12-07T12:31:18.000Z", snippet: "Please check the leak" },
  { kind: "wo", id: 2, label: "WO #100413", author: "Jasper", emailedAt: "2026-12-07T12:40:00.000Z", snippet: "Gutters done" },
  { kind: "txn", id: 3, label: "Bank transaction", author: "Pam", emailedAt: "2026-12-07T11:31:47.000Z", snippet: "Receipt?" },
];

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
    init?.method === "POST"
      ? { ok: true, json: async () => ({ sent: JSON.parse(String(init.body)).items.length, failed: [] }) }
      : { ok: true, json: async () => ({ date: "2026-12-07", notes, replyOn: true }) }
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ResendNoteEmails", () => {
  it("lists the day's note emails to me, all ticked, and sends them", async () => {
    const user = userEvent.setup();
    render(<ResendNoteEmails today="2026-12-07" />);
    expect(await screen.findByText("WO #100412")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3);

    await user.click(screen.getByRole("checkbox", { name: /WO #100413/ })); // skip one
    await user.click(screen.getByRole("button", { name: "Send 2 to me" }));
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(post[1].body)).toEqual({ date: "2026-12-07", items: [{ kind: "wo", id: 1 }, { kind: "txn", id: 3 }] });
    expect(await screen.findByText(/Sent 2/)).toBeInTheDocument();
  });

  it("warns when reply-by-email isn't on, and won't send", async () => {
    fetchMock.mockImplementation(async () => ({ ok: true, json: async () => ({ date: "2026-12-07", notes, replyOn: false }) }));
    render(<ResendNoteEmails today="2026-12-07" />);
    expect(await screen.findByText(/isn't on yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /send/i })).toBeDisabled();
  });
});
