// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkOrderNotes } from "@/app/(app)/work-orders/WorkOrderNotes";

// The real Tiptap editor is tested in RichNoteEditor.test.tsx; here a textarea
// stands in for it (contenteditable typing is unreliable in jsdom).
vi.mock("@/components/RichNoteEditor", () => ({
  default: ({
    ariaLabel,
    initialHtml,
    onChange,
    onMentionsChange,
    onSubmit,
  }: {
    ariaLabel: string;
    initialHtml?: string;
    onChange: (html: string, text: string) => void;
    onMentionsChange?: (emails: string[]) => void;
    onSubmit?: () => void;
  }) => (
    <textarea
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onSubmit?.();
        }
      }}
      defaultValue={(initialHtml ?? "").replace(/<[^>]+>/g, "")}
      onChange={(e) => {
        const v = e.target.value;
        onChange(v ? `<p>${v}</p>` : "", v);
        // Stand in for the typeahead: treat "@email" tokens as picked mentions.
        onMentionsChange?.(Array.from(v.matchAll(/@([\w.+-]+@[\w.-]+)/g)).map((m) => m[1].toLowerCase()));
      }}
    />
  ),
}));

const ok = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body));
      // The route emails whoever is picked OR mentioned, so mirror that here.
      const picked = Array.isArray(b.emailTo) ? b.emailTo : b.emailTo ? [b.emailTo] : [];
      const mentioned = Array.isArray(b.mentions) ? b.mentions : [];
      const recipients = [...new Set([...picked, ...mentioned])];
      return ok({ note: { id: 8, body: b.body, bodyHtml: b.bodyHtml ?? null, authorName: "Paul Landman", authorEmail: "paul@pmi.com", createdAt: "2026-11-02T15:00:00.000Z", editedAt: null, emailedTo: recipients.length ? recipients.join(", ") : null }, emailed: recipients.length > 0 }, 201);
    }
    if (init?.method === "PATCH") {
      const b = JSON.parse(String(init.body));
      return ok({ note: { id: b.id, body: b.body, bodyHtml: b.bodyHtml ?? null, authorName: "Paul Landman", authorEmail: "paul@pmi.com", createdAt: "2026-11-01T14:00:00.000Z", editedAt: "2026-11-02T16:00:00.000Z", emailedTo: null } });
    }
    if (init?.method === "DELETE") return ok({ ok: true });
    return ok({
      notes: [{ id: 7, body: "Called the vendor", authorName: "Paul Landman", authorEmail: "paul@pmi.com", createdAt: "2026-11-01T14:00:00.000Z", editedAt: null, emailedTo: null }],
      staff: [
        { name: "Jasper Jed Belen", email: "jasper@pmi.com" },
        { name: "Paul Landman", email: "paul@pmi.com" },
      ],
      assigneeEmail: "jasper@pmi.com",
      me: "paul@pmi.com",
      canModerate: false,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const wo = { id: "abc", number: "100480", issue: "Garage door wire broke" };
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(String(c[1].body)));

describe("WorkOrderNotes", () => {
  it("Esc closes the notes pane", async () => {
    const onClose = vi.fn();
    render(<WorkOrderNotes wo={wo} onClose={onClose} />);
    await screen.findByText("Called the vendor");
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("Esc with the Email to list open just closes the list", async () => {
    const onClose = vi.fn();
    render(<WorkOrderNotes wo={wo} onClose={onClose} />);
    await screen.findByText("Called the vendor");
    await userEvent.click(screen.getByRole("button", { name: "Email to" }));
    expect(screen.getByRole("button", { name: "Email to" }).getAttribute("aria-expanded")).toBe("true");
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Email to" }).getAttribute("aria-expanded")).toBe("false");
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows the existing notes with who wrote them", async () => {
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    expect(await screen.findByText("Called the vendor")).toBeTruthy();
    expect(screen.getByText(/Paul Landman ·/)).toBeTruthy();
  });

  it("Add note saves without emailing", async () => {
    const onAdded = vi.fn();
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} onAdded={onAdded} />);
    await screen.findByText("Called the vendor");
    await user.type(screen.getByLabelText(/new note/i), "Owner approved");
    await user.click(screen.getByRole("button", { name: /^add note$/i }));
    expect(posts()).toEqual([{ woId: "abc", body: "Owner approved", bodyHtml: "<p>Owner approved</p>" }]);
    expect(await screen.findByText("Owner approved")).toBeTruthy();
    expect(onAdded).toHaveBeenCalled();
  });

  it("Ctrl+Enter (or Cmd+Enter) adds the note", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    await user.type(screen.getByLabelText(/new note/i), "Owner approved{Control>}{Enter}{/Control}");
    expect(posts()).toEqual([{ woId: "abc", body: "Owner approved", bodyHtml: "<p>Owner approved</p>" }]);
    expect(await screen.findByText("Owner approved")).toBeTruthy();
    await user.type(screen.getByLabelText(/new note/i), "Second{Meta>}{Enter}{/Meta}");
    expect(posts()).toHaveLength(2);
  });

  it("Ctrl+Enter on an empty note does nothing", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    await user.type(screen.getByLabelText(/new note/i), "{Control>}{Enter}{/Control}");
    expect(posts()).toEqual([]);
  });

  it("Ctrl+Enter saves an edit", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    await user.click(screen.getByRole("button", { name: /^edit$/i }));
    const box = screen.getByLabelText(/edit note/i);
    await user.clear(box);
    await user.type(box, "Booked Tuesday{Control>}{Enter}{/Control}");
    const patches = fetchMock.mock.calls.filter((c) => c[1]?.method === "PATCH").map((c) => JSON.parse(String(c[1].body)));
    expect(patches).toEqual([{ id: 7, body: "Booked Tuesday", bodyHtml: "<p>Booked Tuesday</p>" }]);
  });

  it("Add note & email sends to the chosen person, defaulting to the assignee", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    expect(screen.getByRole("button", { name: /email to/i })).toHaveTextContent("Jasper Jed Belen");
    await user.type(screen.getByLabelText(/new note/i), "Please call the vendor");
    await user.click(screen.getByRole("button", { name: /add note & email/i }));
    expect(posts()).toEqual([{ woId: "abc", body: "Please call the vendor", bodyHtml: "<p>Please call the vendor</p>", emailTo: ["jasper@pmi.com"] }]);
    expect(await screen.findByText(/note added and emailed jasper@pmi.com/i)).toBeTruthy();
  });

  it("can email several people: tick them in the Email to list", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    await user.click(screen.getByRole("button", { name: /email to/i }));
    const jasper = screen.getByRole("checkbox", { name: "Jasper Jed Belen" });
    const paul = screen.getByRole("checkbox", { name: "Paul Landman" });
    expect(jasper).toBeChecked(); // the assignee, pre-ticked
    await user.click(paul);
    expect(screen.getByRole("button", { name: /email to/i })).toHaveTextContent("2 people");
    await user.type(screen.getByLabelText(/new note/i), "FYI both");
    await user.click(screen.getByRole("button", { name: /add note & email/i }));
    expect(posts()).toEqual([{ woId: "abc", body: "FYI both", bodyHtml: "<p>FYI both</p>", emailTo: ["jasper@pmi.com", "paul@pmi.com"] }]);
    expect(await screen.findByText(/note added and emailed jasper@pmi.com, paul@pmi.com/i)).toBeTruthy();
  });

  it("plain Add note emails whoever you @mentioned, and marks it sent", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    // No "email to" tick — just mention someone in the note and hit Add note.
    await user.type(screen.getByLabelText(/new note/i), "heads up @jasper@pmi.com");
    await user.click(screen.getByRole("button", { name: /^add note$/i }));
    expect(posts()).toEqual([
      { woId: "abc", body: "heads up @jasper@pmi.com", bodyHtml: "<p>heads up @jasper@pmi.com</p>", mentions: ["jasper@pmi.com"] },
    ]);
    expect(await screen.findByText(/note added and emailed jasper@pmi.com/i)).toBeTruthy();
    // The saved note itself shows the emailed-to marker, like a send-and-save note.
    expect(screen.getByText((_, el) => el?.tagName === "P" && /· emailed jasper@pmi\.com/.test(el.textContent ?? ""))).toBeTruthy();
  });

  it("Add note & email is off until someone is ticked", async () => {
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    await user.type(screen.getByLabelText(/new note/i), "x");
    await user.click(screen.getByRole("button", { name: /email to/i }));
    await user.click(screen.getByRole("checkbox", { name: "Jasper Jed Belen" })); // untick the default
    expect(screen.getByRole("button", { name: /add note & email/i })).toBeDisabled();
  });

  it("won't add an empty note", async () => {
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    expect((screen.getByRole("button", { name: /^add note$/i }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("edits your own note in place and reports the change", async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} onChanged={onChanged} />);
    await screen.findByText("Called the vendor");

    await user.click(screen.getByRole("button", { name: /^edit$/i }));
    const box = screen.getByLabelText(/edit note/i);
    await user.clear(box);
    await user.type(box, "Vendor is booked for Tuesday");
    await user.click(screen.getByRole("button", { name: /^save$/i }));

    const patches = fetchMock.mock.calls.filter((c) => c[1]?.method === "PATCH").map((c) => JSON.parse(String(c[1].body)));
    expect(patches).toEqual([{ id: 7, body: "Vendor is booked for Tuesday", bodyHtml: "<p>Vendor is booked for Tuesday</p>" }]);
    expect(await screen.findByText("Vendor is booked for Tuesday")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.tagName === "P" && /· edited/.test(el.textContent ?? ""))).toBeTruthy();
    expect(onChanged).toHaveBeenCalled();
  });

  it("deletes a note after confirming and tells the parent", async () => {
    const onChanged = vi.fn();
    const user = userEvent.setup();
    render(<WorkOrderNotes wo={wo} onClose={() => {}} onChanged={onChanged} />);
    await screen.findByText("Called the vendor");

    await user.click(screen.getByRole("button", { name: /^delete$/i }));
    expect(window.confirm).toHaveBeenCalled();
    const dels = fetchMock.mock.calls.filter((c) => c[1]?.method === "DELETE").map((c) => String(c[0]));
    expect(dels[0]).toContain("id=7");
    expect(await screen.findByText(/no notes yet/i)).toBeTruthy();
    expect(onChanged).toHaveBeenCalledWith(null, 0);
  });

  it("hides edit/delete on notes you didn't write (and aren't an admin for)", async () => {
    fetchMock.mockImplementationOnce(async () =>
      ok({
        notes: [{ id: 7, body: "Called the vendor", authorName: "Jasper Jed Belen", authorEmail: "jasper@pmi.com", createdAt: "2026-11-01T14:00:00.000Z", editedAt: null, emailedTo: null }],
        staff: [],
        assigneeEmail: "",
        me: "paul@pmi.com",
        canModerate: false,
      })
    );
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    await screen.findByText("Called the vendor");
    expect(screen.queryByRole("button", { name: /^edit$/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /^delete$/i })).toBeNull();
  });

  it("shows a rich note's formatting, links and pictures", async () => {
    fetchMock.mockImplementationOnce(async () =>
      ok({
        notes: [{ id: 9, body: "See quote", bodyHtml: '<p><strong>See</strong> <a href="https://x.com/q" target="_blank" rel="noopener noreferrer">quote</a></p><img src="https://s.co/a.jpg" alt="leak" />', authorName: "Paul Landman", authorEmail: "paul@pmi.com", createdAt: "2026-11-01T14:00:00.000Z", editedAt: null, emailedTo: null }],
        staff: [], assigneeEmail: "", me: "paul@pmi.com", canModerate: false,
      })
    );
    render(<WorkOrderNotes wo={wo} onClose={() => {}} />);
    const link = await screen.findByRole("link", { name: "quote" });
    expect(link.getAttribute("href")).toBe("https://x.com/q");
    expect(screen.getByText("See").tagName).toBe("STRONG");
    expect(screen.getByRole("img", { name: "leak" }).getAttribute("src")).toBe("https://s.co/a.jpg");
  });
});
