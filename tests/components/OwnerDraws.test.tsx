// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OwnerDraws } from "@/app/(app)/accounting/owner-draws/OwnerDraws";
import { buildDrawRows, type DrawRecord } from "@/lib/owner-draws";
import type { DrawPayment } from "@/lib/owner-draw-payments";

const push = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh }) }));

const rec = (r: Partial<DrawRecord> = {}): DrawRecord => ({
  portfolioId: "75",
  balanceOverride: null,
  reserveOverride: null,
  unpaidOverride: null,
  note: "",
  approvedAt: null,
  approvedBy: null,
  paidAt: null,
  paidBy: null,
  lockedAt: null,
  lockedBy: null,
  snapshot: null,
  ...r,
});

const live = [
  { portfolioId: "75", name: "Grant Holdings", owners: ["Ann Owner"], balance: 3000, reserve: 500, unpaid: 100, hold: false },
  { portfolioId: "9", name: "Able Trust", owners: [], balance: 172.56, reserve: 500, unpaid: 250, hold: true },
];
const bills = new Map([
  [
    "75",
    [
      { billId: "1", description: "Pest Control", amount: 30, dateDue: "2026-11-15" },
      { billId: "2", description: "Mgt Fee", amount: 70, dateDue: "2026-11-01" },
    ],
  ],
]);
const rows = (records: DrawRecord[] = [], previous: DrawRecord[] = []) => buildDrawRows({ live, bills, records, previous });

let fetchMock: ReturnType<typeof vi.fn>;
const answer = (record: DrawRecord) => ({ ok: true, json: async () => ({ record }) });
beforeEach(() => {
  fetchMock = vi.fn(async () => answer(rec()));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const view = (over: Partial<Parameters<typeof OwnerDraws>[0]> = {}) =>
  render(
    <OwnerDraws
      month="2026-11"
      months={["2026-11", "2026-10"]}
      isCurrent
      initialRows={rows()}
      canApprove
      rentvineAccount="acme"
      {...over}
    />
  );
const rowOf = (name: string) => screen.getByRole("row", { name: new RegExp(name) });
const sentBodies = () => fetchMock.mock.calls.map((c) => JSON.parse(String((c[1] as RequestInit).body)));

describe("OwnerDraws", () => {
  it("lists each owner with Rentvine's numbers and the amount due", () => {
    view();
    const g = rowOf("Grant Holdings");
    expect(within(g).getByLabelText("Balance for Grant Holdings")).toHaveValue("3,000.00");
    expect(within(g).getByLabelText("Reserve for Grant Holdings")).toHaveValue("500.00");
    expect(within(g).getByLabelText("Unpaid bills for Grant Holdings")).toHaveValue("100.00");
    expect(within(g).getByTestId("due-75")).toHaveTextContent("$2,400.00");
    // Negative due and a Rentvine hold are flagged.
    const a = rowOf("Able Trust");
    expect(within(a).getByTestId("due-9")).toHaveTextContent("-$577.44");
    expect(within(a).getByText(/hold/i)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open grant holdings in rentvine/i })).toHaveAttribute(
      "href",
      "https://acme.rentvine.com/portfolios/75"
    );
  });

  it("editing the reserve saves it and recalculates the amount due", async () => {
    fetchMock.mockResolvedValueOnce(answer(rec({ reserveOverride: 250 })));
    view();
    const input = screen.getByLabelText("Reserve for Grant Holdings");
    await userEvent.clear(input);
    await userEvent.type(input, "250");
    await userEvent.tab();
    expect(sentBodies()[0]).toEqual({ month: "2026-11", portfolioId: "75", action: "set", field: "reserve", value: 250 });
    expect(screen.getByTestId("due-75")).toHaveTextContent("$2,650.00");
    // Shows what Rentvine says and offers a reset.
    expect(within(rowOf("Grant Holdings")).getByText(/Rentvine: \$500\.00/)).toBeInTheDocument();
    fetchMock.mockResolvedValueOnce(answer(rec()));
    await userEvent.click(screen.getByRole("button", { name: "Reset reserve for Grant Holdings" }));
    expect(sentBodies()[1]).toMatchObject({ action: "set", field: "reserve", value: null });
    expect(screen.getByTestId("due-75")).toHaveTextContent("$2,400.00");
  });

  it("shows the bills behind the unpaid amount", async () => {
    view();
    await userEvent.click(screen.getByRole("button", { name: "2 bills" }));
    expect(screen.getByText("Pest Control")).toBeInTheDocument();
    expect(screen.getByText("Mgt Fee")).toBeInTheDocument();
  });

  it("shows the payments received for the month, each cleared or pending", async () => {
    const pay = (o: Partial<DrawPayment>): DrawPayment => ({
      id: "rvpay_1",
      kind: "rent",
      payer: "Jane Renter",
      property: "12 Oak Ave",
      propertyId: null,
      propertyName: null,
      amount: 1500,
      datePosted: "2026-11-01",
      status: "cleared",
      clearDate: "2026-11-04",
      expectedClear: null,
      returnDate: null,
      ...o,
    });
    view({
      payments: {
        "75": [
          pay({}),
          pay({ id: "rvpay_2", payer: "Sam Renter", amount: 900, datePosted: "2026-11-20", status: "pending", clearDate: null, expectedClear: "2026-11-25" }),
        ],
      },
    });
    // Only owners with payments get the link.
    expect(within(rowOf("Able Trust")).queryByRole("button", { name: /payment/ })).not.toBeInTheDocument();
    await userEvent.click(within(rowOf("Grant Holdings")).getByRole("button", { name: "2 payments" }));
    const list = screen.getByRole("list", { name: "Payments for Grant Holdings" });
    expect(within(list).getByText(/Jane Renter/)).toBeInTheDocument();
    expect(within(list).getByText("Cleared Nov 4")).toBeInTheDocument();
    expect(within(list).getByText(/Sam Renter/)).toBeInTheDocument();
    expect(within(list).getByText("Pending · clears ~Nov 25")).toBeInTheDocument();
    expect(screen.getByText(/Cleared \$1,500\.00 · Pending \$900\.00/)).toBeInTheDocument();
  });

  it("shows payments and bills side by side when both are open", async () => {
    const p: DrawPayment = {
      id: "rvpay_1", kind: "rent", payer: "Jane Renter", property: "12 Oak Ave", propertyId: null, propertyName: null, amount: 1500, datePosted: "2026-11-01",
      status: "cleared", clearDate: "2026-11-04", expectedClear: null, returnDate: null,
    };
    view({ payments: { "75": [p] } });
    const grant = rowOf("Grant Holdings");
    await userEvent.click(within(grant).getByRole("button", { name: "1 payment" }));
    await userEvent.click(within(grant).getByRole("button", { name: "2 bills" }));
    const payList = screen.getByRole("list", { name: "Payments for Grant Holdings" });
    const billList = screen.getByRole("list", { name: "Bills for Grant Holdings" });
    expect(payList.closest("tr")).toBe(billList.closest("tr")); // one row, two columns
    // Bills line up under the "Unpaid bills" header; payments sit to its left.
    const startCol = (el: HTMLElement) => {
      let n = 0;
      for (let c = el.closest("td")!.previousElementSibling; c; c = c.previousElementSibling) n += (c as HTMLTableCellElement).colSpan;
      return n;
    };
    const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
    expect(startCol(billList)).toBe(headers.indexOf("Unpaid bills"));
    expect(startCol(payList)).toBeLessThan(startCol(billList));
    expect(within(payList).queryByText(/12 Oak Ave/)).not.toBeInTheDocument(); // no address on payments
    // Either one alone still opens.
    await userEvent.click(within(grant).getByRole("button", { name: "1 payment" }));
    expect(screen.queryByRole("list", { name: "Payments for Grant Holdings" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Bills for Grant Holdings" })).toBeInTheDocument();
  });

  it("the payments link is green when everything has cleared, red when anything hasn't", () => {
    const pay = (id: string, status: DrawPayment["status"]): DrawPayment => ({
      id,
      kind: "rent",
      payer: "Jane Renter",
      property: "12 Oak Ave",
      propertyId: null,
      propertyName: null,
      amount: 100,
      datePosted: "2026-11-01",
      status,
      clearDate: null,
      expectedClear: null,
      returnDate: null,
    });
    view({ payments: { "75": [pay("a", "cleared"), pay("b", "non_ach")], "9": [pay("c", "cleared"), pay("d", "pending"), pay("e", "returned")] } });
    const green = within(rowOf("Grant Holdings")).getByRole("button", { name: "2 payments" });
    expect(green).toHaveAttribute("title", "All cleared");
    expect(green.className).toMatch(/text-emerald/);
    const red = within(rowOf("Able Trust")).getByRole("button", { name: "3 payments" });
    expect(red).toHaveAttribute("title", "2 not cleared yet");
    expect(red.className).toMatch(/text-red/);
  });

  it("an owner with two units gets a complete row per unit, typed in by hand and saved", async () => {
    const pay = (o: Partial<DrawPayment>): DrawPayment => ({
      id: "rvpay_1",
      kind: "rent",
      payer: null,
      property: "164 W 19th St",
      propertyId: null,
      propertyName: null,
      amount: 0,
      datePosted: "2026-11-01",
      status: "cleared",
      clearDate: null,
      expectedClear: null,
      returnDate: null,
      ...o,
    });
    const unitBills = new Map([
      [
        "75",
        [
          { billId: "1", description: "Pest Control", amount: 30, dateDue: "2026-11-15", propertyId: "83", unit: "Cottage" },
          { billId: "2", description: "Mgt Fee", amount: 70, dateDue: "2026-11-01", propertyId: "84", unit: "Main" },
        ],
      ],
    ]);
    view({
      initialRows: buildDrawRows({ live, bills: unitBills, records: [], previous: [] }),
      units: {
        "75": [
          { id: "84", street: "164 W 19th St" },
          { id: "83", street: "164 W 19th St" },
        ],
        "9": [{ id: "12", street: "1 Blue Sky Ct" }],
      },
      payments: {
        "75": [
          pay({ id: "a", propertyId: "84", propertyName: "Main", amount: 3000 }),
          pay({ id: "b", propertyId: "83", propertyName: "Cottage", amount: 1800, status: "pending" }),
        ],
      },
      unitReserves: { "84": 500, "83": 0 },
      unitRecords: [{ portfolioId: "75", propertyId: "83", balance: 1000, reserve: null, unpaid: null }],
    });
    const main = screen.getByRole("row", { name: "Unit: Main" });
    // Balance starts empty; reserve and unpaid bills start from Rentvine (unit's reserve, unit's bills).
    expect(within(main).getByLabelText("Balance for Main")).toHaveValue("");
    expect(within(main).getByLabelText("Reserve for Main")).toHaveValue("500.00");
    expect(within(main).getByLabelText("Unpaid bills for Main")).toHaveValue("70.00");
    expect(within(main).getByTestId("unit-due-84")).toHaveTextContent("");
    expect(main).not.toHaveTextContent("In $"); // no money in/out line
    // A saved number comes back when you return to the page.
    const cottage = screen.getByRole("row", { name: "Unit: Cottage" });
    expect(within(cottage).getByLabelText("Balance for Cottage")).toHaveValue("1,000.00");
    expect(within(cottage).getByTestId("unit-due-83")).toHaveTextContent("$970.00"); // 1,000 − 0 − 30

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        record: rec(),
        unitRecords: [
          { portfolioId: "75", propertyId: "83", balance: 1000, reserve: null, unpaid: null },
          { portfolioId: "75", propertyId: "84", balance: 1200, reserve: null, unpaid: null },
        ],
      }),
    });
    const bal = within(main).getByLabelText("Balance for Main");
    await userEvent.type(bal, "1200");
    await userEvent.tab();
    expect(sentBodies()[0]).toEqual({ month: "2026-11", portfolioId: "75", propertyId: "84", action: "unitSet", field: "balance", value: 1200 });
    expect(within(screen.getByRole("row", { name: "Unit: Main" })).getByTestId("unit-due-84")).toHaveTextContent("$630.00");
    // The owner row checks the units against Rentvine's owner balance.
    expect(within(rowOf("Grant Holdings")).getByTestId("units-check-75")).toHaveTextContent("Units $2,200.00 · $800.00 not split");

    // The unit's own links open only that unit's payments / bills.
    await userEvent.click(within(cottage).getByRole("button", { name: "1 payment" }));
    expect(within(screen.getByRole("list", { name: "Payments for Cottage" })).getAllByRole("listitem")).toHaveLength(1);
    await userEvent.click(within(cottage).getByRole("button", { name: "1 bill" }));
    expect(within(screen.getByRole("list", { name: "Bills for Cottage" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Pest Control$30.00",
    ]);

    // One property: no unit rows.
    expect(screen.queryByRole("row", { name: "Unit: 1 Blue Sky Ct" })).not.toBeInTheDocument();
  });

  it("collapses an owner's unit rows into the owner line, and opens them again", async () => {
    view({ units: { "75": [{ id: "84", street: "Main St" }, { id: "83", street: "Back St" }] } });
    expect(screen.getByRole("row", { name: "Unit: Main St" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide units for Grant Holdings" }));
    expect(screen.queryByRole("row", { name: "Unit: Main St" })).not.toBeInTheDocument();
    expect(screen.queryByRole("row", { name: "Unit: Back St" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show units for Grant Holdings" }));
    expect(screen.getByRole("row", { name: "Unit: Back St" })).toBeInTheDocument();
    // An owner with one property has no toggle.
    expect(screen.queryByRole("button", { name: /units for Able Trust/ })).not.toBeInTheDocument();
  });

  it("clearing a unit's number sends null (back to its default)", async () => {
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ record: rec(), unitRecords: [] }) });
    view({
      units: { "75": [{ id: "84", street: "Main St" }, { id: "83", street: "Back St" }] },
      unitRecords: [{ portfolioId: "75", propertyId: "84", balance: 50, reserve: null, unpaid: null }],
    });
    const input = screen.getByLabelText("Balance for Main St");
    await userEvent.clear(input);
    await userEvent.tab();
    expect(sentBodies()[0]).toMatchObject({ propertyId: "84", action: "unitSet", field: "balance", value: null });
  });

  it("says why Rentvine's per-unit figures are missing", () => {
    view({ units: { "75": [{ id: "84", street: "Main St" }, { id: "83", street: "Back St" }] }, unitError: "Rentvine property report failed (HTTP 400)." });
    expect(screen.getByText(/Unit figures from Rentvine aren't available: Rentvine property report failed \(HTTP 400\)\./)).toBeInTheDocument();
  });

  it("unit rows leave out payments for people who can't see tenant payments", () => {
    view({ units: { "75": [{ id: "84", street: "Main St" }, { id: "83", street: "Back St" }] } });
    const main = screen.getByRole("row", { name: "Unit: Main St" });
    expect(within(main).queryByRole("button", { name: /payment/ })).not.toBeInTheDocument();
  });

  it("sorts by a column header, and back the other way on a second click", async () => {
    view();
    const names = () => screen.getAllByRole("link", { name: /^Open / }).map((a) => a.textContent);
    expect(names()).toEqual(["Able Trust", "Grant Holdings"]); // A–Z to start
    await userEvent.click(screen.getByRole("button", { name: "Sort by Owner" }));
    await userEvent.click(screen.getByRole("button", { name: "Sort by Owner" }));
    expect(names()).toEqual(["Grant Holdings", "Able Trust"]); // Z–A
    await userEvent.click(screen.getByRole("button", { name: "Sort by Due to owner" }));
    expect(names()).toEqual(["Able Trust", "Grant Holdings"]); // -577.44 before 2,400
    await userEvent.click(screen.getByRole("button", { name: "Sort by Due to owner" }));
    expect(names()).toEqual(["Grant Holdings", "Able Trust"]);
    expect(screen.getByRole("columnheader", { name: /Due to owner/ })).toHaveAttribute("aria-sort", "descending");
  });

  it("filters: unpaid bills, multi-unit owners", async () => {
    view({ units: { "9": [{ id: "1", street: "A" }, { id: "2", street: "B" }] }, initialRows: buildDrawRows({ live: [live[0], { ...live[1], unpaid: 0 }], bills, records: [], previous: [] }) });
    const names = () => screen.getAllByRole("link", { name: /^Open / }).map((a) => a.textContent);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Show" }), "bills");
    expect(names()).toEqual(["Grant Holdings"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Show" }), "multi");
    expect(names()).toEqual(["Able Trust"]);
  });

  it("no payments link without access to tenant payments", () => {
    view(); // payments not passed
    expect(screen.queryByRole("button", { name: /payments?$/ })).not.toBeInTheDocument();
  });

  it("approves with the amount on screen, and marks paid", async () => {
    const snapshot = { name: "Grant Holdings", owners: ["Ann Owner"], balance: 3000, reserve: 500, unpaid: 100, hold: false, bills: [] };
    fetchMock.mockResolvedValueOnce(answer(rec({ approvedAt: "2026-11-05T14:00:00Z", approvedBy: "Boss", snapshot })));
    view();
    await userEvent.click(screen.getByRole("checkbox", { name: "Approve Grant Holdings" }));
    expect(sentBodies()[0]).toEqual({ month: "2026-11", portfolioId: "75", action: "approve", expectDue: 2400 });
    expect(screen.getByRole("checkbox", { name: "Approve Grant Holdings" })).toBeChecked();
    expect(within(rowOf("Grant Holdings")).getByText(/Boss/)).toBeInTheDocument();

    fetchMock.mockResolvedValueOnce(
      answer(rec({ approvedAt: "2026-11-05T14:00:00Z", approvedBy: "Boss", paidAt: "2026-11-05T15:00:00Z", paidBy: "JR", snapshot }))
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Paid Grant Holdings" }));
    expect(sentBodies()[1]).toMatchObject({ action: "paid" });
    expect(screen.getByRole("checkbox", { name: "Paid Grant Holdings" })).toBeChecked();
    // Paid rows lock their numbers.
    expect(screen.getByLabelText("Reserve for Grant Holdings")).toBeDisabled();
  });

  it("locks a row: freezes the figure, disables its inputs, and flips the badge", async () => {
    const snapshot = { name: "Grant Holdings", owners: ["Ann Owner"], balance: 3000, reserve: 500, unpaid: 100, hold: false, bills: [] };
    fetchMock.mockResolvedValueOnce(answer(rec({ lockedAt: "2026-11-05T14:00:00Z", lockedBy: "JR", snapshot })));
    view();
    const before = rowOf("Grant Holdings");
    expect(within(before).queryByText("Live")).not.toBeInTheDocument(); // only "Locked" is flagged
    expect(within(before).getByLabelText("Reserve for Grant Holdings")).toBeEnabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "Lock Grant Holdings" }));
    expect(sentBodies()[0]).toEqual({ month: "2026-11", portfolioId: "75", action: "lock", expectDue: 2400 });
    expect(screen.getByRole("checkbox", { name: "Lock Grant Holdings" })).toBeChecked();
    const after = rowOf("Grant Holdings");
    expect(within(after).getByText("Locked")).toBeInTheDocument();
    expect(within(after).getByText(/JR/)).toBeInTheDocument();
    // A locked row's numbers can't be edited until it's unlocked.
    expect(within(after).getByLabelText("Reserve for Grant Holdings")).toBeDisabled();
  });

  it("only the approver can tick Approve", () => {
    view({ canApprove: false });
    expect(screen.getByRole("checkbox", { name: "Approve Grant Holdings" })).toBeDisabled();
    expect(screen.getByRole("checkbox", { name: "Paid Grant Holdings" })).toBeEnabled();
  });

  it("shows the server's message when a save is refused", async () => {
    fetchMock.mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Rentvine's numbers changed" }) });
    view();
    await userEvent.click(screen.getByRole("checkbox", { name: "Approve Grant Holdings" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Rentvine's numbers changed");
    expect(screen.getByRole("checkbox", { name: "Approve Grant Holdings" })).not.toBeChecked();
  });

  it("shows each owner's latest note and opens the notes thread", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ notes: [], staff: [], me: "", canModerate: true }) });
    view({
      noteSummaries: { "75": { count: 2, latest: "Charge next month: fridge $890", latestAt: "2026-11-01T00:00:00Z", latestBy: "JR" } },
    });
    expect(within(rowOf("Grant Holdings")).getByText("Charge next month: fridge $890")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Notes for Grant Holdings" }));
    expect(await screen.findByRole("dialog", { name: "Notes for Grant Holdings" })).toBeInTheDocument();
    expect(String(fetchMock.mock.calls[0][0])).toBe("/api/accounting/owner-draw-notes?portfolio=75");
    // Rich text, like Maintenance's notes.
    expect(await screen.findByRole("button", { name: "Bold" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add picture or PDF" })).toBeInTheDocument();
  });

  it("takes fresh rows from the server after a refresh", () => {
    const { rerender } = view();
    const fresh = buildDrawRows({
      live: [{ ...live[0], balance: 4000 }, live[1]],
      bills,
      records: [],
      previous: [],
    });
    rerender(
      <OwnerDraws month="2026-11" months={["2026-11"]} isCurrent initialRows={fresh} canApprove rentvineAccount="acme" />
    );
    expect(screen.getByTestId("due-75")).toHaveTextContent("$3,400.00");
  });

  it("filters to rows waiting on approval, and totals what's due", async () => {
    view();
    expect(screen.getByTestId("total-due")).toHaveTextContent("$2,400.00");
    await userEvent.type(screen.getByPlaceholderText(/search owners/i), "able");
    expect(screen.queryByRole("row", { name: /Grant Holdings/ })).not.toBeInTheDocument();
  });

  it("switches month", async () => {
    view();
    await userEvent.selectOptions(screen.getByLabelText("Month"), "2026-10");
    expect(push).toHaveBeenCalledWith("/accounting/owner-draws?month=2026-10");
  });
});
