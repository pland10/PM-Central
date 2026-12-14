// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DataTable, type Column, type Facet } from "@/components/DataTable";
import { DataViewProvider } from "@/components/DataViewContext";
import { ALL_DATA } from "@/lib/access/data-view";

type Row = { id: string; address: string; city: string; rent: number; status: string; start: string | null };

const rows: Row[] = [
  { id: "1", address: "66 Francis Court", city: "Elmont", rent: 2500, status: "active", start: "2026-04-01" },
  { id: "2", address: "25 Thorney Lane", city: "Valley Stream", rent: 3100, status: "closed", start: "2024-10-01" },
  { id: "3", address: "9 Oak Ave", city: "Elmont", rent: 1800, status: "active", start: null },
  { id: "4", address: "120 Pine St", city: "Hempstead", rent: 2500, status: "active", start: "2025-06-15" },
];

const columns: Column<Row>[] = [
  { key: "address", header: "Address", sortable: true, sortValue: (r) => r.address, render: (r) => r.address },
  {
    key: "city",
    header: "City",
    sortable: true,
    sortValue: (r) => r.city,
    render: (r) => r.city,
    filter: { type: "select", value: (r) => r.city },
  },
  {
    key: "rent",
    header: "Rent",
    sortable: true,
    sortValue: (r) => r.rent,
    render: (r) => `$${r.rent}`,
    filter: { type: "number", value: (r) => r.rent },
  },
  { key: "start", header: "Start", render: (r) => r.start ?? "—", filter: { type: "date", value: (r) => r.start } },
];

const facets: Facet<Row>[] = [
  {
    key: "status",
    label: "Status",
    options: [
      { value: "active", label: "Active" },
      { value: "closed", label: "Closed" },
    ],
    match: (r, v) => r.status === v,
  },
];

function setup(props: Partial<Parameters<typeof DataTable<Row>>[0]> = {}) {
  const user = userEvent.setup();
  const utils = render(
    <DataTable<Row>
      rows={rows}
      columns={columns}
      rowKey={(r) => r.id}
      search={(r) => `${r.address} ${r.city}`}
      facets={facets}
      {...props}
    />
  );
  const addresses = () =>
    [...utils.container.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")!.textContent);
  return { user, addresses };
}

describe("DataTable", () => {
  it("collapsibleFilters: on phones the filters fold behind a Filters button showing how many are active", async () => {
    const { user } = setup({ collapsibleFilters: true, initialFacets: { status: "active" } });
    const btn = screen.getByRole("button", { name: "Filters · 1 active" });
    expect(btn).toHaveAttribute("aria-expanded", "false");
    expect(btn.className).toMatch(/sm:hidden/);
    const panel = screen.getByPlaceholderText("Search…").parentElement!;
    expect(panel.id).toBe(btn.getAttribute("aria-controls"));
    expect(panel.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(panel.className).toMatch(/sm:contents/);
    await user.click(btn);
    expect(btn).toHaveAttribute("aria-expanded", "true");
    expect(panel.className).not.toMatch(/(^|\s)hidden(\s|$)/);
  });

  it("no Filters button unless collapsibleFilters is set", () => {
    setup();
    expect(screen.queryByRole("button", { name: /^Filters/ })).not.toBeInTheDocument();
  });

  it("renders every row and the count", () => {
    const { addresses } = setup();
    expect(addresses()).toEqual(["66 Francis Court", "25 Thorney Lane", "9 Oak Ave", "120 Pine St"]);
    expect(screen.getByText("4 of 4")).toBeInTheDocument();
  });

  it("searches case-insensitively across the search text", async () => {
    const { user, addresses } = setup();
    await user.type(screen.getByPlaceholderText("Search…"), "ELMONT");
    expect(addresses()).toEqual(["66 Francis Court", "9 Oak Ave"]);
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
    expect(screen.getByText("1 filter active")).toBeInTheDocument();
  });

  it("filters by a facet", async () => {
    const { user, addresses } = setup();
    await user.selectOptions(screen.getByDisplayValue("Status: All"), "closed");
    expect(addresses()).toEqual(["25 Thorney Lane"]);
  });

  it("clears every filter at once", async () => {
    const { user, addresses } = setup();
    await user.type(screen.getByPlaceholderText("Search…"), "elmont");
    await user.selectOptions(screen.getByDisplayValue("Status: All"), "active");
    expect(screen.getByText("2 filters active")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear" }));

    expect(addresses()).toHaveLength(4);
    expect(screen.queryByText(/filters? active/)).toBeNull();
  });

  it("cycles a column sort ascending → descending → off", async () => {
    const { user, addresses } = setup();
    const header = screen.getByText("Address");

    await user.click(header);
    expect(addresses()).toEqual(["120 Pine St", "25 Thorney Lane", "66 Francis Court", "9 Oak Ave"]);
    await user.click(header);
    expect(addresses()).toEqual(["9 Oak Ave", "66 Francis Court", "25 Thorney Lane", "120 Pine St"]);
    await user.click(header);
    expect(addresses()).toEqual(["66 Francis Court", "25 Thorney Lane", "9 Oak Ave", "120 Pine St"]);
  });

  it("adds a secondary sort with shift-click", async () => {
    const { user, addresses } = setup();

    await user.click(screen.getByText("Rent"));
    await user.keyboard("{Shift>}");
    await user.click(screen.getByText("Address"));
    await user.keyboard("{/Shift}");

    // rent asc; the two $2500 rows ordered by address
    expect(addresses()).toEqual(["9 Oak Ave", "120 Pine St", "66 Francis Court", "25 Thorney Lane"]);
  });

  it("starts from an initial sort and initial facet", () => {
    const { addresses } = setup({ initialSort: { key: "rent", dir: "desc" }, initialFacets: { status: "active" } });
    expect(addresses()).toEqual(["66 Francis Court", "120 Pine St", "9 Oak Ave"]);
  });

  it.each([
    ["select", { city: { sels: ["Elmont", "Hempstead"] } }, ["66 Francis Court", "9 Oak Ave", "120 Pine St"]],
    ["number min/max", { rent: { min: "2000", max: "3000" } }, ["66 Francis Court", "120 Pine St"]],
    ["date range (undated rows excluded)", { start: { from: "2025-01-01", to: "2026-12-31" } }, ["66 Francis Court", "120 Pine St"]],
  ])("applies a %s column filter", (_label, initialColumnFilters, expected) => {
    const { addresses } = setup({ initialColumnFilters });
    expect(addresses()).toEqual(expected);
  });

  it("shows an empty state when nothing matches", async () => {
    const { user } = setup();
    await user.type(screen.getByPlaceholderText("Search…"), "no such place");
    expect(screen.getByText("0 of 4")).toBeInTheDocument();
  });

  // One scrollbar: the header stays pinned against the page's own scroll, not
  // inside a height-capped box with a second scrollbar.
  it("pins the header without a scroll box of its own", () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);

    const table = screen.getByRole("table");
    const box = table.parentElement!;
    expect(box.className).not.toMatch(/max-h-/);
    expect(box.className).not.toMatch(/(^|\s)overflow-auto(\s|$)/);
    expect(box.className).not.toMatch(/(^|\s)overflow-hidden(\s|$)/); // would also trap the sticky header
    for (const th of table.querySelectorAll("th")) expect(th.className).toMatch(/\bsticky\b/);
    // Pins below any sticky page header above it (pages set --sticky-offset).
    for (const th of table.querySelectorAll("th")) expect(th.style.top).toBe("var(--sticky-offset, 0px)");
  });

  it("keeps a header on one line when the column asks for it", () => {
    const cols: Column<Row>[] = [
      { key: "address", header: "Address", render: (r) => r.address },
      { key: "city", header: "City name", nowrap: true, render: (r) => r.city },
    ];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} />);
    expect(screen.getByRole("columnheader", { name: /city name/i }).className).toMatch(/\bwhitespace-nowrap\b/);
    expect(screen.getByRole("columnheader", { name: /address/i }).className).not.toMatch(/whitespace-nowrap/);
  });

  it("reports the rows currently shown after filtering", async () => {
    const seen: string[][] = [];
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        search={(r) => r.address}
        onFilteredChange={(shown) => seen.push(shown.map((r) => r.id))}
      />
    );
    await userEvent.setup().type(screen.getByRole("textbox"), "oak");
    expect(seen.at(-1)).toEqual(["3"]);
  });

  it("centers a column's header and cells when asked", () => {
    const cols: Column<Row>[] = [{ key: "city", header: "City", align: "center", render: (r) => r.city }];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} />);
    expect(screen.getByRole("columnheader", { name: /city/i }).className).toMatch(/\btext-center\b/);
    expect(screen.getAllByRole("cell")[0].className).toMatch(/\btext-center\b/);
  });

  it("lets a wide table grow past the page edge (page scrolls sideways) instead of clipping it", () => {
    const { container } = render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} wide />);
    const box = container.querySelector("table")!.parentElement!;
    expect(box.className).toMatch(/\bw-max\b/);
    expect(box.className).toMatch(/\bmin-w-full\b/);
    expect(box.className).not.toMatch(/overflow-x/);
  });

  it("in scroll-box mode, scrolls the table in its own box so the header stays pinned while wide columns stay reachable", () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} scrollBox />);
    const table = screen.getByRole("table");
    const box = table.parentElement!;
    expect(box.className).toMatch(/(^|\s)overflow-auto(\s|$)/); // both axes: sideways scroll + pinned header
    expect(box.style.maxHeight).toMatch(/100vh/); // tall enough to fill the screen, not the page
    for (const th of table.querySelectorAll("th")) {
      expect(th.className).toMatch(/\bsticky\b/);
      expect(th.style.top).toBe("0px"); // pinned to the top of its own box
    }
  });

  it("in scroll-box mode, sizes the box to the screen space below its top, so the page itself doesn't scroll", () => {
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
      top: 403, bottom: 0, left: 0, right: 0, width: 0, height: 0, x: 0, y: 403, toJSON: () => ({}),
    } as DOMRect);
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} scrollBox />);
    const box = screen.getByRole("table").parentElement!;
    // 403px from the top + the page's 24px bottom padding; never shorter than 20rem.
    expect(box.style.maxHeight).toBe("max(20rem, calc(100vh - 427px))");
    spy.mockRestore();
  });

  it("in scroll-box mode, also leaves room for whatever sits below the box (a card's padding + border), so there's no second scrollbar", () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      if (this.dataset.page) return rect(0, 737); // page content, incl. its 24px bottom padding
      if (this.querySelector(":scope > table")) return rect(400, 700); // the scroll box
      return rect(0, 0);
    });
    render(
      <main>
        <div data-page="1">
          <section>
            <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} scrollBox />
          </section>
        </div>
      </main>
    );
    const box = screen.getByRole("table").parentElement!;
    // 400px top + 37px below the box (12px card padding + 1px border + 24px page padding).
    expect(box.style.maxHeight).toBe("max(20rem, calc(100vh - 437px))");
    spy.mockRestore();
  });

  it("uses tighter cell padding when dense", () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} dense />);
    expect(screen.getAllByRole("columnheader")[0].className).toMatch(/\bpx-2\b/);
    expect(screen.getAllByRole("cell")[0].className).toMatch(/\bpx-2\b/);
  });

  it("applies rowClassName only to matching rows", () => {
    render(
      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        rowClassName={(r) => (r.status === "closed" ? "split-tint" : undefined)}
      />
    );
    expect(screen.getByText("25 Thorney Lane").closest("tr")).toHaveClass("split-tint");
    expect(screen.getByText("66 Francis Court").closest("tr")).not.toHaveClass("split-tint");
  });

  // Typing in a column filter shrinks the table, which nudges the page's
  // scroll position; that used to close the popover after every letter.
  it("keeps a text filter open while typing, even when the page scrolls", async () => {
    const user = userEvent.setup();
    const cols: Column<Row>[] = [
      { key: "address", header: "Address", render: (r) => r.address, filter: { type: "text", value: (r) => r.address } },
    ];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} />);
    await user.click(screen.getByTitle("Filter"));
    const box = screen.getByPlaceholderText("Contains…");
    for (const ch of "oak") {
      await user.type(box, ch);
      window.dispatchEvent(new Event("scroll")); // layout shift after the rows filter
    }
    expect(screen.getByPlaceholderText("Contains…")).toHaveValue("oak");
    expect(screen.getByText("1 of 4")).toBeInTheDocument();
  });

  it("still closes the filter on Escape or a click outside", async () => {
    const user = userEvent.setup();
    const cols: Column<Row>[] = [
      { key: "address", header: "Address", render: (r) => r.address, filter: { type: "text", value: (r) => r.address } },
    ];
    render(<DataTable rows={rows} columns={cols} rowKey={(r) => r.id} />);
    await user.click(screen.getByTitle("Filter"));
    await user.keyboard("{Escape}");
    expect(screen.queryByPlaceholderText("Contains…")).not.toBeInTheDocument();
    await user.click(screen.getByTitle("Filter"));
    await user.click(document.body);
    expect(screen.queryByPlaceholderText("Contains…")).not.toBeInTheDocument();
  });

  it("offers the Excel export only to people allowed to export", () => {
    const table = <DataTable<Row> rows={rows} columns={columns} rowKey={(r) => r.id} exportName="Leases" />;
    const { unmount } = render(table);
    expect(screen.getByTitle("Export the current view to Excel")).toBeInTheDocument();
    unmount();
    render(<DataViewProvider value={{ ...ALL_DATA, export: false }}>{table}</DataViewProvider>);
    expect(screen.queryByTitle("Export the current view to Excel")).not.toBeInTheDocument();
  });
});

describe("DataTable — hide columns", () => {
  const headers = () => screen.getAllByRole("columnheader").map((h) => h.textContent?.trim());
  const tbl = (key = "t1") => <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} columnsKey={key} />;

  it("has no Columns button unless the table opts in", () => {
    render(<DataTable rows={rows} columns={columns} rowKey={(r) => r.id} />);
    expect(screen.queryByRole("button", { name: /columns/i })).not.toBeInTheDocument();
  });

  it("hides and shows a column from the Columns menu, and remembers it", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const { unmount } = render(tbl());
    await user.click(screen.getByRole("button", { name: /columns/i }));
    await user.click(screen.getByRole("checkbox", { name: "City" }));
    expect(headers().some((h) => h?.startsWith("City"))).toBe(false);
    expect(screen.queryByText("Valley Stream")).not.toBeInTheDocument();
    unmount();

    render(tbl()); // back later: still hidden
    expect(headers().some((h) => h?.startsWith("City"))).toBe(false);
    await user.click(screen.getByRole("button", { name: /columns/i }));
    await user.click(screen.getByRole("checkbox", { name: "City" }));
    expect(headers().some((h) => h?.startsWith("City"))).toBe(true);
  });

  it("each table remembers its own choice", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const { unmount } = render(tbl("a"));
    await user.click(screen.getByRole("button", { name: /columns/i }));
    await user.click(screen.getByRole("checkbox", { name: "Rent" }));
    unmount();
    render(tbl("b"));
    expect(headers().some((h) => h?.startsWith("Rent"))).toBe(true);
  });

  it("won't hide the last visible column", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(tbl("c"));
    await user.click(screen.getByRole("button", { name: /columns/i }));
    for (const n of ["City", "Rent", "Start"]) await user.click(screen.getByRole("checkbox", { name: n }));
    expect(screen.getByRole("checkbox", { name: "Address" })).toBeDisabled();
  });

  it("hiding a column drops its filter, so rows don't vanish for no visible reason", async () => {
    localStorage.clear();
    const user = userEvent.setup();
    render(
      <DataTable rows={rows} columns={columns} rowKey={(r) => r.id} columnsKey="d" initialColumnFilters={{ city: { sels: ["Elmont"] } }} />
    );
    expect(screen.queryByText("25 Thorney Lane")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /columns/i }));
    await user.click(screen.getByRole("checkbox", { name: "City" }));
    expect(screen.getByText("25 Thorney Lane")).toBeInTheDocument();
  });
});
