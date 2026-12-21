// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingSheet, type MeetingRow } from "@/app/(app)/meetings/MeetingSheet";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear(); // collapsed sections persist in localStorage between tests
  fetchMock = vi.fn(async () => ({ ok: true }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const row = (o: Partial<MeetingRow> & { id: string; label: string }): MeetingRow => ({
  address: `${o.label} addr`,
  active: true,
  tags: "",
  sortKey: o.label,
  note: "",
  lastNote: null,
  owner: null,
  tenants: [],
  woNeeded: false,
  ...o,
});

const rentals = [
  row({ id: "r1", label: "1 Main St" }),
  row({ id: "r2", label: "9 Oak Ave", active: false, lastNote: { date: "2026-11-09", body: "leak fixed" } }),
];
const squatter = [row({ id: "s1", label: "5 Pine St" })];

function renderSheet() {
  render(
    <MeetingSheet date="2026-11-16" dateOptions={["2026-11-16", "2026-11-09"]} rentals={rentals} squatterWatch={squatter} removed={[]} />
  );
}

describe("MeetingSheet", () => {
  it("lists the owner and tenants under the address (no tenant line for a vacant house)", () => {
    render(
      <MeetingSheet
        date="2026-11-23"
        dateOptions={["2026-11-23"]}
        rentals={[
          row({ id: "a", label: "29 Parkway Ave", owner: "Ann Smith", tenants: ["Timothy Robert Walker", "Jane Walker"] }),
          row({ id: "b", label: "5 Vacant Rd", owner: "Bob Owner" }),
        ]}
        squatterWatch={[]}
        removed={[]}
      />
    );
    expect(screen.getByText("Owner: Ann Smith")).toBeInTheDocument();
    expect(screen.getByText("Tenants: Timothy Robert Walker, Jane Walker")).toBeInTheDocument();
    expect(screen.getByText("Owner: Bob Owner")).toBeInTheDocument();
    expect(screen.getAllByText(/^Tenants?:/)).toHaveLength(1);
  });

  it("says Tenant (singular) for one tenant", () => {
    render(<MeetingSheet date="2026-11-23" dateOptions={["2026-11-23"]} rentals={[row({ id: "a", label: "1 A St", tenants: ["Solo Renter"] })]} squatterWatch={[]} removed={[]} />);
    expect(screen.getByText("Tenant: Solo Renter")).toBeInTheDocument();
  });

  it("shows both sections with their houses, and last-meeting context", () => {
    renderSheet();
    expect(screen.getByText("Rental Units")).toBeInTheDocument();
    expect(screen.getByText("Squatter Watch")).toBeInTheDocument();
    expect(screen.getByText("1 Main St")).toBeInTheDocument();
    expect(screen.getByText("5 Pine St")).toBeInTheDocument();
    expect(screen.getByText(/Last meeting .*leak fixed/)).toBeInTheDocument();
  });

  it("seeds each textarea from the row's note for the current date (so a date switch, which remounts, shows that date's notes)", () => {
    render(
      <MeetingSheet
        date="2026-11-16"
        dateOptions={["2026-11-16"]}
        rentals={[row({ id: "r1", label: "1 Main St", note: "roof leaking" })]}
        squatterWatch={[]}
        removed={[]}
      />
    );
    expect(screen.getByLabelText("Notes for 1 Main St")).toHaveValue("roof leaking");
  });

  it("saves a note to the API on blur, with the property + date", async () => {
    const user = userEvent.setup();
    renderSheet();
    const box = screen.getByLabelText("Notes for 1 Main St");
    await user.type(box, "roof needs a look");
    await user.tab(); // blur
    expect(fetchMock).toHaveBeenCalledWith("/api/meetings/notes", expect.objectContaining({ method: "POST" }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ propertyId: "r1", date: "2026-11-16", body: "roof needs a look" });
    expect(await screen.findByText("Saved")).toBeInTheDocument();
  });

  it("filters to active-only, hiding inactive houses", async () => {
    const user = userEvent.setup();
    renderSheet();
    expect(screen.getByText("9 Oak Ave")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "active" }));
    expect(screen.queryByText("9 Oak Ave")).not.toBeInTheDocument();
    expect(screen.getByText("1 Main St")).toBeInTheDocument();
  });

  it("removes an INACTIVE house from the list via the API and refreshes", async () => {
    const user = userEvent.setup();
    renderSheet();
    const oakRow = screen.getByText("9 Oak Ave").closest("li")!; // r2 is inactive
    await user.click(within(oakRow).getByRole("button", { name: /remove from list/i }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ propertyId: "r2", removed: true });
    expect(refresh).toHaveBeenCalled();
  });

  it("does not offer Remove on an active house", () => {
    renderSheet();
    const mainRow = screen.getByText("1 Main St").closest("li")!; // r1 is active
    expect(within(mainRow).queryByRole("button", { name: /remove from list/i })).not.toBeInTheDocument();
  });

  it("collapses a section so its houses hide (to reach the other group)", async () => {
    const user = userEvent.setup();
    renderSheet();
    expect(screen.getByText("1 Main St")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Rental Units/ }));
    expect(screen.queryByText("1 Main St")).not.toBeInTheDocument(); // collapsed to the header row
    expect(screen.getByText("5 Pine St")).toBeInTheDocument(); // Squatter Watch still visible
  });

  it("changes the meeting date by navigating", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.selectOptions(screen.getByLabelText("Meeting date"), "2026-11-09");
    expect(push).toHaveBeenCalledWith("/meetings?date=2026-11-09");
  });

  it("has a 'WO needed' checkbox per house that saves right away for this meeting date", async () => {
    const user = userEvent.setup();
    render(
      <MeetingSheet
        date="2026-11-23"
        dateOptions={["2026-11-23"]}
        rentals={[row({ id: "r1", label: "1 Main St" }), row({ id: "r3", label: "3 Elm St", woNeeded: true })]}
        squatterWatch={[]}
        removed={[]}
      />
    );
    const box = screen.getByRole("checkbox", { name: "Work order needed for 1 Main St" });
    expect(box).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Work order needed for 3 Elm St" })).toBeChecked();

    await user.click(box);
    expect(box).toBeChecked();
    const call = fetchMock.mock.calls.find((c) => c[0] === "/api/meetings/wo-needed");
    expect(call).toBeTruthy();
    expect(JSON.parse(call![1].body)).toEqual({ propertyId: "r1", date: "2026-11-23", needed: true });
  });

  it("puts the box back if the save fails", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce({ ok: false });
    render(
      <MeetingSheet date="2026-11-23" dateOptions={["2026-11-23"]} rentals={[row({ id: "r1", label: "1 Main St" })]} squatterWatch={[]} removed={[]} />
    );
    const box = screen.getByRole("checkbox", { name: "Work order needed for 1 Main St" });
    await user.click(box);
    await vi.waitFor(() => expect(box).not.toBeChecked());
  });
});

describe("MeetingSheet — LeadSimple task button", () => {
  it("each house gets a + LS task button for editors; it opens the popup with that house's note", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ users: [] }) })));
    const user = userEvent.setup();
    render(
      <MeetingSheet
        date="2026-11-23"
        dateOptions={["2026-11-23"]}
        rentals={[row({ id: "a", label: "1 A St", note: "Fix the gate" })]}
        squatterWatch={[]}
        removed={[]}
        canCreateLsTask
      />
    );
    await user.click(screen.getByRole("button", { name: "LS task for 1 A St" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByLabelText(/what/i)).toHaveValue("Fix the gate");
    vi.unstubAllGlobals();
  });

  it("a house with LS tasks still waiting shows them on the button until they're added in LeadSimple", async () => {
    render(
      <MeetingSheet
        date="2026-11-23"
        dateOptions={["2026-11-23"]}
        rentals={[row({ id: "a", label: "1 A St" }), row({ id: "b", label: "2 B St" })]}
        squatterWatch={[]}
        removed={[]}
        canCreateLsTask
        lsPending={{ a: 2 }}
      />
    );
    const a = screen.getByRole("button", { name: "LS task for 1 A St" });
    expect(a).toHaveTextContent("✓ LS task (2)");
    expect(a).toHaveAttribute("title", "2 LS tasks waiting to be added in LeadSimple");
    expect(a.className).toMatch(/bg-amber/);
    const b = screen.getByRole("button", { name: "LS task for 2 B St" });
    expect(b).toHaveTextContent("+ LS task");
    expect(b.className).not.toMatch(/bg-amber/);
  });

  it("adding a task marks the house right away", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? { ok: true, json: async () => ({ task: { id: 1 } }) }
          : { ok: true, json: async () => ({ users: [{ id: "u1", name: "Ann" }] }) }
      )
    );
    const user = userEvent.setup();
    render(
      <MeetingSheet
        date="2026-11-23"
        dateOptions={["2026-11-23"]}
        rentals={[row({ id: "a", label: "1 A St", note: "Fix the gate" })]}
        squatterWatch={[]}
        removed={[]}
        canCreateLsTask
      />
    );
    await user.click(screen.getByRole("button", { name: "LS task for 1 A St" }));
    const dialog = screen.getByRole("dialog");
    await within(dialog).findByRole("option", { name: "Ann" });
    await user.selectOptions(within(dialog).getByLabelText("For"), "u1");
    await user.click(within(dialog).getByRole("button", { name: "Save for LeadSimple" }));
    expect(await screen.findByText(/✓ LS task \(1\)/)).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("no button without edit access", () => {
    render(<MeetingSheet date="2026-11-23" dateOptions={["2026-11-23"]} rentals={[row({ id: "a", label: "1 A St" })]} squatterWatch={[]} removed={[]} />);
    expect(screen.queryByRole("button", { name: /LS task/ })).not.toBeInTheDocument();
  });
});

describe("MeetingSheet — never stale after navigating away and back", () => {
  const sheet = (rows: MeetingRow[], loadedAt?: number) => (
    <MeetingSheet date="2026-11-16" dateOptions={["2026-11-16"]} rentals={rows} squatterWatch={[]} removed={[]} loadedAt={loadedAt} />
  );

  it("a copy of the page from an earlier visit fetches fresh data when it opens", () => {
    render(sheet([row({ id: "a", label: "1 A St" })], Date.now() - 60_000));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("a freshly loaded page doesn't fetch again", () => {
    render(sheet([row({ id: "a", label: "1 A St" })], Date.now()));
    expect(refresh).not.toHaveBeenCalled();
  });

  it("coming back with the browser's back button fetches fresh data", () => {
    render(sheet([row({ id: "a", label: "1 A St" })], Date.now()));
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("fresh data replaces notes you haven't touched, and keeps what you're typing", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      sheet([row({ id: "a", label: "1 A St", note: "old" }), row({ id: "b", label: "2 B St", note: "old b" })], Date.now())
    );
    const b = screen.getByLabelText("Notes for 2 B St");
    await user.clear(b);
    await user.type(b, "typing now");
    rerender(sheet([row({ id: "a", label: "1 A St", note: "saved last visit" }), row({ id: "b", label: "2 B St", note: "old b" })], Date.now()));
    expect(screen.getByLabelText("Notes for 1 A St")).toHaveValue("saved last visit");
    expect(screen.getByLabelText("Notes for 2 B St")).toHaveValue("typing now");
  });

  it("fresh data also updates the WO needed ticks", () => {
    const { rerender } = render(sheet([row({ id: "a", label: "1 A St" })], Date.now()));
    expect(screen.getByLabelText("Work order needed for 1 A St")).not.toBeChecked();
    rerender(sheet([row({ id: "a", label: "1 A St", woNeeded: true })], Date.now()));
    expect(screen.getByLabelText("Work order needed for 1 A St")).toBeChecked();
  });
});
