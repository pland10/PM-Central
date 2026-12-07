// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LsTasksBoard } from "@/app/(app)/meetings/ls-tasks/LsTasksBoard";
import { claudeChromePrompt } from "@/lib/ls-todo";
import type { QueuedTask } from "@/lib/ls-task-queue-db";

const task = (o: Partial<QueuedTask>): QueuedTask => ({
  id: 1,
  propertyId: "p1",
  propertyLabel: "12 Oak Ave",
  propertyAddress: "12 Oak Ave, Huntington, NY 11743",
  what: "Fix the gutter",
  assigneeId: "u1",
  assigneeName: "Jasper",
  dueDate: "2026-12-14",
  priority: "P1",
  linkTo: "owner",
  meetingDate: "2026-12-07",
  createdBy: "Paul",
  createdAt: "2026-12-07T15:00:00.000Z",
  doneAt: null,
  doneBy: null,
  ...o,
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (_u: string, init?: RequestInit) => ({
    ok: true,
    json: async () => ({ ok: true, task: task({ doneAt: "2026-12-07T16:00:00.000Z", doneBy: "Paul" }), ...(init ? {} : {}) }),
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("LsTasksBoard", () => {
  it("shows each waiting task with everything LeadSimple needs", () => {
    render(<LsTasksBoard pending={[task({})]} done={[]} canEdit pageUrl="https://app.example.com/meetings/ls-tasks" />);
    const card = screen.getByRole("article", { name: "LS task 1" });
    for (const t of ["Fix the gutter", "Jasper", "Dec 14, 2026", "P1", "12 Oak Ave, Huntington, NY 11743", "Owner deal (Rentvine Owners)"]) {
      expect(within(card).getByText(t, { exact: false })).toBeInTheDocument();
    }
  });

  it("marks a task done (it moves to Done)", async () => {
    const user = userEvent.setup();
    render(<LsTasksBoard pending={[task({})]} done={[]} canEdit pageUrl="https://x" />);
    await user.click(screen.getByRole("button", { name: "Mark done: Fix the gutter" }));
    const call = fetchMock.mock.calls.find((c) => c[1]?.method === "PATCH")!;
    expect(JSON.parse(call[1].body)).toEqual({ id: 1, done: true });
    expect(screen.queryByRole("article", { name: "LS task 1" })).not.toBeInTheDocument();
    expect(screen.getByText(/Done \(1\)/)).toBeInTheDocument();
  });

  it("has the instructions for Claude in Chrome, ready to copy", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<LsTasksBoard pending={[task({})]} done={[]} canEdit pageUrl="https://app.example.com/meetings/ls-tasks" />);
    await user.click(screen.getByRole("button", { name: /copy instructions/i }));
    expect(writeText).toHaveBeenCalledWith(claudeChromePrompt("https://app.example.com/meetings/ls-tasks"));
    expect(screen.getByText(/copied/i)).toBeInTheDocument();
  });

  it("view-only: no Mark done / Remove", () => {
    render(<LsTasksBoard pending={[task({})]} done={[]} canEdit={false} pageUrl="https://x" />);
    expect(screen.queryByRole("button", { name: /mark done/i })).not.toBeInTheDocument();
  });
});

describe("claudeChromePrompt", () => {
  it("tells Claude where the list is, how to fill Add Task, and to mark each done", () => {
    const p = claudeChromePrompt("https://app.example.com/meetings/ls-tasks");
    expect(p).toContain("https://app.example.com/meetings/ls-tasks");
    expect(p).toMatch(/Add Task/);
    expect(p).toMatch(/P1, P2 or P3/);
    expect(p).toMatch(/Mark done/);
    expect(p).toMatch(/one at a time/i);
    // Deal links are added from inside the deal, in the pipeline the task names.
    expect(p).toMatch(/Rentvine Owners/);
    expect(p).toMatch(/Rentvine Tenants/);
    expect(p).toMatch(/inside that deal/i);
    expect(p).toMatch(/No link/);
  });
});

describe("LsTasksBoard — edit", () => {
  it("Edit opens the task in the popup; saving reloads the list", async () => {
    let edited = false;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        edited = true;
        return { ok: true, json: async () => ({ ok: true, task: { id: 1 } }) };
      }
      if (String(url).includes("queue=1"))
        return { ok: true, json: async () => ({ pending: [task({ assigneeName: edited ? "Pam" : "Jasper" })], done: [] }) };
      return { ok: true, json: async () => ({ users: [{ id: "u1", name: "Jasper" }, { id: "u2", name: "Pam" }] }) };
    });
    const user = userEvent.setup();
    render(<LsTasksBoard pending={[task({})]} done={[]} canEdit pageUrl="https://x" />);
    await user.click(screen.getByRole("button", { name: "Edit: Fix the gutter" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Pam" });
    await user.selectOptions(within(dialog).getByLabelText(/for/i), "u2");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    expect(await within(screen.getByRole("article", { name: "LS task 1" })).findByText("Pam")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
