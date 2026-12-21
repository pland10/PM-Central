// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LsTaskDialog } from "@/app/(app)/meetings/LsTaskDialog";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
    init?.method === "POST"
      ? { ok: true, json: async () => ({ ok: true, task: { id: 1 } }) }
      : { ok: true, json: async () => ({ users: [{ id: "u1", name: "Jasper" }, { id: "u2", name: "Pam" }] }) }
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const open = () =>
  render(<LsTaskDialog propertyId="p1" label="12 Oak Ave" note="Fix the gutter" meetingDate="2026-12-07" today="2026-12-08" onClose={() => {}} />);

describe("LsTaskDialog", () => {
  it("asks who, due date and priority (P1/P2/P3), with the meeting note as the task", async () => {
    open();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: /12 Oak Ave/ })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/what/i)).toHaveValue("Fix the gutter");
    expect(await within(dialog).findByRole("option", { name: "Pam" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/due/i)).toHaveValue("2026-12-08"); // the day it's created, by default
    expect(within(dialog).getByRole("radio", { name: "P2" })).toBeChecked();
    expect(within(dialog).getAllByRole("radio", { name: /^P\d$/ }).map((r) => r.getAttribute("value"))).toEqual(["P1", "P2", "P3"]);
    // Linked to the owner deal unless changed.
    expect(within(dialog).getByRole("radio", { name: /owner deal/i })).toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /tenant deal/i })).not.toBeChecked();
    expect(within(dialog).getByRole("radio", { name: /no link/i })).not.toBeChecked();
  });

  it("saves it to the LS tasks waiting list; remembers who", async () => {
    const user = userEvent.setup();
    open();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.selectOptions(within(dialog).getByLabelText("For"), "u2");
    await user.click(within(dialog).getByRole("radio", { name: "P1" }));
    await user.click(within(dialog).getByRole("radio", { name: /tenant deal/i }));
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(post[0]).toBe("/api/meetings/ls-task");
    expect(JSON.parse(post[1].body)).toEqual({
      propertyId: "p1",
      userId: "u2",
      date: "2026-12-08",
      priority: "P1",
      what: "Fix the gutter",
      meetingDate: "2026-12-07",
      linkTo: "tenant",
    });
    expect(await screen.findByText(/waiting on the LS tasks tab/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ls tasks/i })).toHaveAttribute("href", "/meetings/ls-tasks");
    expect(localStorage.getItem("pmi.lsTaskUser")).toBe("u2");
  });

  it("adds several tasks for the same house: same or different text, one person each", async () => {
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(
      <LsTaskDialog propertyId="p1" label="12 Oak Ave" note="Fix the gutter" meetingDate="2026-12-07" today="2026-12-08" onClose={() => {}} onSaved={onSaved} />
    );
    let dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.selectOptions(within(dialog).getByLabelText("For"), "u2");
    await user.click(within(dialog).getByRole("radio", { name: "P1" }));
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    await screen.findByText(/waiting on the LS tasks tab/i);

    // Same text for someone else: the form comes back with everything but the person.
    await user.click(screen.getByRole("button", { name: "Add another task" }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText(/what/i)).toHaveValue("Fix the gutter");
    expect(within(dialog).getByLabelText("For")).toHaveValue("");
    expect(within(dialog).getByRole("radio", { name: "P1" })).toBeChecked();
    await user.selectOptions(within(dialog).getByLabelText("For"), "u1");
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    await screen.findByText(/waiting on the LS tasks tab/i);

    // A different task.
    await user.click(screen.getByRole("button", { name: "Add another task" }));
    dialog = screen.getByRole("dialog");
    await user.clear(within(dialog).getByLabelText(/what/i));
    await user.type(within(dialog).getByLabelText(/what/i), "Order the parts");
    await user.selectOptions(within(dialog).getByLabelText("For"), "u1");
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));

    const posts = fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1].body));
    expect(posts.map((p) => [p.userId, p.what, p.priority])).toEqual([
      ["u2", "Fix the gutter", "P1"],
      ["u1", "Fix the gutter", "P1"],
      ["u1", "Order the parts", "P1"],
    ]);
    expect(onSaved).toHaveBeenCalledTimes(3);
    // The saved screen lists everything added for the house this time.
    const list = await screen.findByRole("list", { name: "Added for 12 Oak Ave" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Pam: Fix the gutter",
      "Jasper: Fix the gutter",
      "Jasper: Order the parts",
    ]);
  });

  it("Save & add another saves and stays on the form for the next one", async () => {
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(
      <LsTaskDialog propertyId="p1" label="12 Oak Ave" note="Fix the gutter" meetingDate="2026-12-07" today="2026-12-08" onClose={() => {}} onSaved={onSaved} />
    );
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.selectOptions(within(dialog).getByLabelText("For"), "u2");
    await user.click(within(dialog).getByRole("button", { name: "Save & add another" }));
    // Still the form: text kept, person cleared, what was saved listed.
    expect(await within(dialog).findByRole("list", { name: "Added for 12 Oak Ave" })).toHaveTextContent("Pam: Fix the gutter");
    expect(within(dialog).getByLabelText(/what/i)).toHaveValue("Fix the gutter");
    expect(within(dialog).getByLabelText("For")).toHaveValue("");
    await user.selectOptions(within(dialog).getByLabelText("For"), "u1");
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    const list = await screen.findByRole("list", { name: "Added for 12 Oak Ave" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Pam: Fix the gutter", "Jasper: Fix the gutter"]);
    expect(screen.getByText(/waiting on the LS tasks tab/i)).toBeInTheDocument();
    expect(fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1].body).userId)).toEqual(["u2", "u1"]);
    expect(onSaved).toHaveBeenCalledTimes(2);
  });

  it("no Save & add another when editing a waiting task", async () => {
    render(
      <LsTaskDialog
        propertyId="p1"
        label="12 Oak Ave"
        note=""
        meetingDate="2026-12-07"
        today="2026-12-08"
        onClose={() => {}}
        existing={{ id: 9, what: "x", assigneeId: "u1", dueDate: "2026-12-14", priority: "P2", linkTo: "owner" }}
      />
    );
    await screen.findByRole("option", { name: "Pam" });
    expect(screen.queryByRole("button", { name: "Save & add another" })).not.toBeInTheDocument();
  });

  it("won't send without a person", async () => {
    const user = userEvent.setup();
    open();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    expect(fetchMock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(false);
    expect(within(dialog).getByText(/pick who/i)).toBeInTheDocument();
  });
});

describe("LsTaskDialog — name check and edit", () => {
  it("warns when the text names someone else, offers the fix, and asks before saving anyway", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === "POST"
        ? { ok: true, json: async () => ({ ok: true, task: { id: 1 } }) }
        : { ok: true, json: async () => ({ users: [{ id: "j", name: "Jasper Jed Belen" }, { id: "r", name: "John Ray 2 Belen" }] }) }
    );
    localStorage.setItem("pmi.lsTaskUser", "r"); // remembered from last time
    const user = userEvent.setup();
    render(<LsTaskDialog propertyId="p1" label="161 Smithtown" note="JASPER: check the bills" meetingDate="2026-12-07" today="2026-12-07" onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(await within(dialog).findByText(/says Jasper but it's assigned to John Ray 2 Belen/i)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save anyway" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: /assign to jasper jed belen/i }));
    expect(within(dialog).queryByText(/says Jasper/i)).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save for LeadSimple" })).toBeInTheDocument();
  });

  it("edits a waiting task: starts with its values and saves the changes", async () => {
    fetchMock.mockImplementation(async (_u: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? { ok: true, json: async () => ({ ok: true, task: { id: 9 } }) }
        : { ok: true, json: async () => ({ users: [{ id: "j", name: "Jasper Jed Belen" }, { id: "r", name: "John Ray 2 Belen" }] }) }
    );
    const onSaved = vi.fn();
    const user = userEvent.setup();
    render(
      <LsTaskDialog
        propertyId="p1"
        label="161 Smithtown"
        note=""
        meetingDate="2026-12-07"
        today="2026-12-07"
        onClose={() => {}}
        existing={{ id: 9, what: "JASPER: check the bills", assigneeId: "r", dueDate: "2026-12-14", priority: "P2", linkTo: "owner" }}
        onSaved={onSaved}
      />
    );
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Jasper Jed Belen" });
    expect(within(dialog).getByLabelText(/what/i)).toHaveValue("JASPER: check the bills");
    expect(within(dialog).getByLabelText(/due/i)).toHaveValue("2026-12-14");
    await user.selectOptions(within(dialog).getByLabelText("For"), "j");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    const call = fetchMock.mock.calls.find((c) => c[1]?.method === "PATCH")!;
    expect(JSON.parse(call[1].body)).toEqual({ id: 9, userId: "j", date: "2026-12-14", priority: "P2", what: "JASPER: check the bills", linkTo: "owner" });
    expect(onSaved).toHaveBeenCalled();
  });
});
