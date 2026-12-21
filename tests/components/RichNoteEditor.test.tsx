// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import RichNoteEditor from "@/components/RichNoteEditor";

beforeAll(() => {
  // jsdom doesn't implement elementFromPoint; ProseMirror calls it when it reads
  // caret coordinates. Returning null is enough for it to no-op.
  if (!document.elementFromPoint) {
    document.elementFromPoint = () => null;
  }
  // Nor text measurement on ranges, which ProseMirror uses to scroll the caret
  // into view after typing. Empty rects are enough.
  const rect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect;
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => Object.assign([], { item: () => null }) as unknown as DOMRectList;
  }
  if (!Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () => rect;
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("RichNoteEditor", () => {
  it("loads existing HTML and has the formatting toolbar", async () => {
    render(<RichNoteEditor ariaLabel="New note" initialHtml="<p>Hello <strong>there</strong></p>" onChange={() => {}} />);
    expect(await screen.findByText("there")).toBeTruthy();
    for (const name of [/bold/i, /italic/i, /underline/i, /bulleted list/i, /numbered list/i, /link/i, /picture or pdf/i]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
  });

  it("uploads a picked picture and inserts it", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ url: "https://s.co/notes/a.png" }) }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" onChange={onChange} />);
    await user.upload(screen.getByLabelText(/choose picture/i), new File([new Uint8Array(10)], "a.png", { type: "image/png" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/work-orders/notes/images");
    expect((init.body as FormData).get("image")).toBeInstanceOf(File);
    const [html] = onChange.mock.calls.at(-1)!;
    expect(html).toContain('src="https://s.co/notes/a.png"');
  });

  it("a photo taken with Take photo is uploaded and inserted", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ url: "https://s.co/notes/cam.jpg" }) }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" onChange={onChange} />);
    await user.upload(screen.getByLabelText("Take photo"), new File([new Uint8Array(10)], "cam.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)![0]).toContain('src="https://s.co/notes/cam.jpg"');
  });

  it("uploads a PDF and adds it as a link with its name (not as a picture)", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 201,
      json: async () => ({ url: "https://s.co/notes/u/Roof_quote.pdf", kind: "file", name: "Roof quote.pdf" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" onChange={onChange} />);
    expect(screen.getByLabelText(/choose picture/i).getAttribute("accept")).toContain("application/pdf");
    await user.upload(screen.getByLabelText(/choose picture/i), new File(["%PDF-1.7"], "Roof quote.pdf", { type: "application/pdf" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const [html, text] = onChange.mock.calls.at(-1)!;
    expect(html).toContain('href="https://s.co/notes/u/Roof_quote.pdf"');
    expect(html).not.toContain("<img");
    expect(text).toContain("Roof quote.pdf");
  });

  it("adds https:// to a link typed without it", async () => {
    vi.spyOn(window, "prompt").mockReturnValue("rentvine.com/wo/1");
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" initialHtml="<p>link</p>" onChange={onChange} />);
    await screen.findByText("link");
    await user.click(screen.getByRole("button", { name: /link/i }));
    // With no selection the URL is inserted as its own link text.
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)![0]).toContain('href="https://rentvine.com/wo/1"');
  });

  it("adds a picture after an existing one instead of replacing it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ url: "https://s.co/notes/b.png" }) })));
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="Edit note" initialHtml='<img src="https://s.co/notes/a.png" alt="first">' onChange={onChange} />);
    await screen.findByRole("img", { name: "first" });
    await user.upload(screen.getByLabelText(/choose picture/i), new File([new Uint8Array(10)], "b.png", { type: "image/png" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const html = onChange.mock.calls.at(-1)![0] as string;
    expect(html).toContain("https://s.co/notes/a.png");
    expect(html).toContain("https://s.co/notes/b.png");
    expect(html.indexOf("a.png")).toBeLessThan(html.indexOf("b.png"));
  });

  it("typing @ opens a staff typeahead; picking someone reports their email", async () => {
    const onMentions = vi.fn();
    const user = userEvent.setup();
    render(
      <RichNoteEditor
        ariaLabel="New note"
        initialHtml="<p></p>"
        mentionStaff={[
          { name: "Jasper Jed Belen", email: "jasper@pmi.com" },
          { name: "Paul Landman", email: "paul@pmi.com" },
        ]}
        onMentionsChange={onMentions}
        onChange={() => {}}
      />
    );
    const box = await screen.findByRole("textbox");
    box.focus();
    await user.type(box, "@jas");
    const option = await screen.findByRole("option", { name: /Jasper/i });
    await user.click(option);
    await waitFor(() => expect(onMentions).toHaveBeenCalledWith(["jasper@pmi.com"]));
  });

  it("Ctrl+Enter / Cmd+Enter calls onSubmit instead of adding a line break", async () => {
    const onSubmit = vi.fn();
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" initialHtml="<p></p>" onChange={onChange} onSubmit={onSubmit} />);
    const box = await screen.findByRole("textbox");
    box.focus();
    await user.type(box, "Hi{Control>}{Enter}{/Control}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(box.innerHTML).not.toMatch(/<br/);
  });

  it("uploads to the URL it's given (Accounting has its own)", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 201, json: async () => ({ url: "https://s.co/x.png" }) }));
    vi.stubGlobal("fetch", fetchMock);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<RichNoteEditor ariaLabel="New note" uploadUrl="/api/accounting/note-images" onChange={onChange} />);
    await user.upload(screen.getByLabelText(/choose picture/i), new File([new Uint8Array(10)], "x.png", { type: "image/png" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe("/api/accounting/note-images");
  });
});
