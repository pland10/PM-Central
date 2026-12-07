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
  render(<LsTaskDialog propertyId="p1" label="12 Oak Ave" note="Fix the gutter" meetingDate="2026-12-07" today="2026-12-07" onClose={() => {}} />);

describe("LsTaskDialog", () => {
  it("asks who, due date and priority (P1/P2/P3), with the meeting note as the task", async () => {
    open();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: /12 Oak Ave/ })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/what/i)).toHaveValue("Fix the gutter");
    expect(await within(dialog).findByRole("option", { name: "Pam" })).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/due/i)).toHaveValue("2026-12-14"); // a week out by default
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
    await user.selectOptions(within(dialog).getByLabelText(/for/i), "u2");
    await user.click(within(dialog).getByRole("radio", { name: "P1" }));
    await user.click(within(dialog).getByRole("radio", { name: /tenant deal/i }));
    await user.click(within(dialog).getByRole("button", { name: /save/i }));
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(post[0]).toBe("/api/meetings/ls-task");
    expect(JSON.parse(post[1].body)).toEqual({
      propertyId: "p1",
      userId: "u2",
      date: "2026-12-14",
      priority: "P1",
      what: "Fix the gutter",
      meetingDate: "2026-12-07",
      linkTo: "tenant",
    });
    expect(await screen.findByText(/waiting on the LS tasks tab/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /ls tasks/i })).toHaveAttribute("href", "/meetings/ls-tasks");
    expect(localStorage.getItem("pmi.lsTaskUser")).toBe("u2");
  });

  it("won't send without a person", async () => {
    const user = userEvent.setup();
    open();
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.click(within(dialog).getByRole("button", { name: /save/i }));
    expect(fetchMock.mock.calls.some((c) => c[1]?.method === "POST")).toBe(false);
    expect(within(dialog).getByText(/pick who/i)).toBeInTheDocument();
  });
});
