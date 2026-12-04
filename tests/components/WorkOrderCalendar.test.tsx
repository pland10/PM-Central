// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkOrderCalendar } from "@/app/(app)/maintenance/WorkOrderCalendar";
import { MaintenanceView } from "@/app/(app)/maintenance/MaintenanceView";
import type { WorkOrderRow } from "@/lib/work-orders";
import type { Visit } from "@/lib/wo-visits";

const NOW = Date.parse("2026-12-03T15:00:00Z"); // Thursday; week = Nov 30 – Dec 6

function wo(over: Partial<WorkOrderRow>): WorkOrderRow {
  return {
    id: over.number ?? "x",
    number: "100",
    issue: "Leaking sink",
    stage: "Work Scheduled",
    terminal: false,
    property: "1 Main St",
    vendor: "",
    assignee: "",
    link: "",
    priority: "",
    propertyId: null,
    lastUpdate: "",
    lastUpdateAt: null,
    createdAt: "2026-11-20T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    closedAt: null,
    dueAt: null,
    rvStatus: "",
    ...over,
  };
}

const rows = [
  wo({ number: "101", issue: "No heat", property: "12 Oak Ave" }),
  wo({ number: "102", issue: "Gutters", property: "9 Elm St" }),
  wo({ number: "103", issue: "Old job", terminal: true, stage: "Cancelled", closedAt: "2026-12-01T00:00:00Z" }),
];
const staff = [
  { name: "Ari", email: "ari@pmi.com" },
  { name: "Pam", email: "pam@pmi.com" },
];
const visit = (o: Partial<Visit>): Visit => ({
  id: 1,
  woId: "101",
  woNumber: "101",
  assignees: ["ari@pmi.com"],
  startAt: "2026-12-04T14:00:00.000Z", // Fri 9:00 AM
  endAt: "2026-12-04T16:00:00.000Z",
  note: "",
  createdBy: "x",
  ...o,
});

let visits: Visit[] = [];
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  visits = [
    visit({}),
    visit({ id: 2, woId: "102", woNumber: "102", assignees: ["pam@pmi.com"], startAt: "2026-12-01T18:00:00.000Z", endAt: "2026-12-01T19:00:00.000Z" }),
    visit({ id: 3, woId: "103", woNumber: "103", assignees: ["pam@pmi.com"] }), // cancelled WO → hidden
  ];
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("upcoming=1"))
      return { ok: true, json: async () => ({ next: { "102": { startAt: "2026-12-05T13:30:00.000Z", endAt: "2026-12-05T15:00:00.000Z", assignees: ["pam@pmi.com"], more: 0 } } }) };
    if (!init?.method || init.method === "GET") return { ok: true, json: async () => ({ visits }) };
    return { ok: true, json: async () => ({ visit: visits[0] }) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const day = (label: RegExp) => screen.getByRole("region", { name: label });

describe("WorkOrderCalendar", () => {
  it("loads this week and puts each visit on its day, with time, WO and people", async () => {
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/work-orders/visits?from=2026-11-30&to=2026-12-07");
    const fri = day(/Fri.*Dec 4/);
    expect(await within(fri).findByText(/9:00 AM/)).toBeInTheDocument();
    expect(within(fri).getByText(/101/)).toBeInTheDocument();
    expect(within(fri).getByText(/No heat/)).toBeInTheDocument();
    expect(within(fri).getByText("Ari")).toBeInTheDocument();
    expect(within(day(/Tue.*Dec 1/)).getByText(/Gutters/)).toBeInTheDocument();
  });

  it("hides visits for cancelled work orders", async () => {
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    await screen.findAllByText(/No heat/);
    expect(screen.queryByText(/Old job/)).not.toBeInTheDocument();
  });

  it("filters to one person", async () => {
    const user = userEvent.setup();
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    await screen.findByText(/Gutters/);
    await user.selectOptions(screen.getByRole("combobox", { name: /person/i }), "ari@pmi.com");
    expect(screen.queryByText(/Gutters/)).not.toBeInTheDocument();
    expect(screen.getByText(/No heat/)).toBeInTheDocument();
  });

  it("moves to the next week", async () => {
    const user = userEvent.setup();
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    await user.click(screen.getByRole("button", { name: /next week/i }));
    await waitFor(() => expect(String(fetchMock.mock.calls.at(-1)![0])).toContain("from=2026-12-07&to=2026-12-14"));
  });

  it("schedules a work order for two people", async () => {
    const user = userEvent.setup();
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    await screen.findByText(/Gutters/);
    await user.click(screen.getByRole("button", { name: /schedule/i }));
    const dialog = screen.getByRole("dialog");
    await user.selectOptions(within(dialog).getByRole("combobox", { name: /work order/i }), "102");
    await user.click(within(dialog).getByRole("checkbox", { name: "Ari" }));
    await user.click(within(dialog).getByRole("checkbox", { name: "Pam" }));
    await user.clear(within(dialog).getByLabelText(/date/i));
    await user.type(within(dialog).getByLabelText(/date/i), "2026-12-05");
    await user.clear(within(dialog).getByLabelText(/start/i));
    await user.type(within(dialog).getByLabelText(/start/i), "08:30");
    await user.clear(within(dialog).getByLabelText(/end/i));
    await user.type(within(dialog).getByLabelText(/end/i), "10:00");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(post[0]).toBe("/api/work-orders/visits");
    expect(JSON.parse(post[1].body)).toMatchObject({
      woId: "102",
      woNumber: "102",
      assignees: ["ari@pmi.com", "pam@pmi.com"],
      date: "2026-12-05",
      start: "08:30",
      end: "10:00",
    });
  });

  it("view-only: no Schedule button and visits aren't editable", async () => {
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit={false} />);
    await screen.findByText(/Gutters/);
    expect(screen.queryByRole("button", { name: /schedule/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit visit/i })).not.toBeInTheDocument();
  });

  it("edits and removes a visit", async () => {
    const user = userEvent.setup();
    render(<WorkOrderCalendar rows={rows} now={NOW} staff={staff} canEdit />);
    await user.click(await screen.findByRole("button", { name: /edit visit.*101/i }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: "Ari" })).toBeChecked();
    expect(within(dialog).getByLabelText(/start/i)).toHaveValue("09:00");
    await user.click(within(dialog).getByRole("button", { name: /remove/i }));
    await user.click(screen.getByRole("button", { name: /yes, remove/i }));
    const del = fetchMock.mock.calls.find((c) => c[1]?.method === "DELETE")!;
    expect(del[0]).toBe("/api/work-orders/visits?id=1");
  });
});

describe("MaintenanceView tabs", () => {
  it("shows a Calendar tab only when the person may see the calendar", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<MaintenanceView rows={rows} now={NOW} />);
    expect(screen.queryByRole("tab", { name: "Calendar" })).not.toBeInTheDocument();
    rerender(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: false, staff }} />);
    await user.click(screen.getByRole("tab", { name: "Calendar" }));
    expect(await screen.findByRole("region", { name: /Fri.*Dec 4/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Work Orders" })).not.toBeInTheDocument();
  });
});

describe("Schedule from the Work orders tab", () => {
  it("each row has a Schedule button that opens the form with that work order picked", async () => {
    const user = userEvent.setup();
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: true, staff }} />);
    await user.click(screen.getByRole("button", { name: "Schedule WO #102" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: /work order/i })).toHaveValue("102");
    await user.click(within(dialog).getByRole("checkbox", { name: "Pam" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const post = fetchMock.mock.calls.find((c) => c[1]?.method === "POST")!;
    expect(JSON.parse(post[1].body)).toMatchObject({ woId: "102", woNumber: "102", assignees: ["pam@pmi.com"], date: "2026-12-03" });
    expect(await screen.findByText(/Scheduled WO #102/)).toBeInTheDocument();
  });

  it("no Schedule buttons for view-only people", () => {
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: false, staff }} />);
    expect(screen.queryByRole("button", { name: /^Schedule WO/ })).not.toBeInTheDocument();
  });
});

describe("Scheduled column on the Work orders tab", () => {
  const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent?.trim() ?? "");
  const next = { "101": { id: 7, startAt: "2026-12-04T14:00:00.000Z", endAt: "2026-12-04T16:00:00.000Z", assignees: ["ari@pmi.com"], note: "gate code 1234", more: 1 } };

  it("shows each work order's next visit, left of Last activity", () => {
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: false, staff, next }} />);
    const h = headers();
    const at = h.findIndex((x) => x.startsWith("Scheduled"));
    expect(at).toBeGreaterThan(-1);
    expect(h[at + 1]).toMatch(/^Last activity/);
    const row = screen.getByText("No heat").closest("tr")!;
    expect(within(row).getByText("Fri, Dec 4 · 9:00 AM")).toBeInTheDocument();
    expect(within(row).getByText(/Ari/)).toBeInTheDocument();
    expect(within(row).getByText(/\+1 more/)).toBeInTheDocument();
  });

  it("no Scheduled column without calendar access", () => {
    render(<MaintenanceView rows={rows} now={NOW} />);
    expect(headers().some((x) => x.startsWith("Scheduled"))).toBe(false);
  });

  it("updates right after scheduling from a row", async () => {
    const user = userEvent.setup();
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: true, staff, next: {} }} />);
    await user.click(screen.getByRole("button", { name: "Schedule WO #102" }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: "Pam" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const row = screen.getByText("Gutters").closest("tr")!;
    expect(await within(row).findByText("Sat, Dec 5 · 8:30 AM")).toBeInTheDocument();
  });

  it("clicking a scheduled time opens that visit for editing (PATCH)", async () => {
    const user = userEvent.setup();
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: true, staff, next }} />);
    const row = screen.getByText("No heat").closest("tr")!;
    await user.click(within(row).getByRole("button", { name: /Edit scheduled visit for WO #101/ }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: /work order/i })).toHaveValue("101");
    expect(within(dialog).getByDisplayValue("gate code 1234")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    const patch = fetchMock.mock.calls.find((c) => c[1]?.method === "PATCH")!;
    expect(patch).toBeTruthy();
    expect(JSON.parse(patch[1].body)).toMatchObject({ id: 7, woId: "101" });
  });

  it("scheduled times are plain text for view-only people", () => {
    render(<MaintenanceView rows={rows} now={NOW} schedule={{ canEdit: false, staff, next }} />);
    const row = screen.getByText("No heat").closest("tr")!;
    expect(within(row).queryByRole("button", { name: /Edit scheduled visit/ })).not.toBeInTheDocument();
    expect(within(row).getByText("Fri, Dec 4 · 9:00 AM")).toBeInTheDocument();
  });

  it("the table has a Columns button for hiding columns", () => {
    render(<MaintenanceView rows={rows} now={NOW} />);
    expect(screen.getByRole("button", { name: /columns/i })).toBeInTheDocument();
  });
});
