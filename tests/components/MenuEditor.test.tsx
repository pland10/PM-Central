// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MenuEditor } from "@/app/(app)/admin/menu/MenuEditor";

const items = [
  { key: "dashboard", label: "Dashboard", enabled: true },
  { key: "search", label: "Search Communications", enabled: true },
  { key: "properties", label: "Properties", enabled: true },
  { key: "tenants", label: "Tenants", enabled: true },
  { key: "squatterWatch", label: "Squatter Watch", enabled: true },
  { key: "workOrders", label: "Work Orders", enabled: false },
];
const layout = {
  entries: [{ item: "dashboard" }, { item: "search" }, { heading: "Property Data", items: ["properties", "tenants", "workOrders"] }],
  hidden: ["squatterWatch"],
};

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
});
afterEach(() => vi.unstubAllGlobals());
const saved = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body);

describe("Admin → Menu", () => {
  it("shows the menu in order, groups with their items, hidden items, and modules that are off", () => {
    render(<MenuEditor initial={layout} items={items} />);
    expect(screen.getByLabelText("Group name")).toHaveValue("Property Data");
    expect(screen.getByText("Work Orders").closest("li")).toHaveTextContent(/off/i);
    expect(within(screen.getByRole("region", { name: /hidden from menu/i })).getByText("Squatter Watch")).toBeInTheDocument();
  });

  it("moves an item, then saves the new order", async () => {
    const user = userEvent.setup();
    render(<MenuEditor initial={layout} items={items} />);
    await user.click(screen.getByRole("button", { name: "Move Search Communications up" }));
    await user.click(screen.getByRole("button", { name: "Save menu" }));
    expect(saved().layout.entries.slice(0, 2)).toEqual([{ item: "search" }, { item: "dashboard" }]);
  });

  it("puts an item into a group, renames the group, hides one and unhides another", async () => {
    const user = userEvent.setup();
    render(<MenuEditor initial={layout} items={items} />);
    await user.selectOptions(screen.getByLabelText("Group for Dashboard"), "Property Data");
    const name = screen.getByLabelText("Group name");
    await user.clear(name);
    await user.type(name, "Records");
    await user.click(screen.getByRole("button", { name: "Hide Search Communications" }));
    await user.click(screen.getByRole("button", { name: "Show Squatter Watch" }));
    await user.click(screen.getByRole("button", { name: "Save menu" }));
    expect(saved().layout).toEqual({
      entries: [{ heading: "Records", items: ["properties", "tenants", "workOrders", "dashboard"] }, { item: "squatterWatch" }],
      hidden: ["search"],
    });
  });

  it("adds a group and resets to the default", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("confirm", () => true);
    render(<MenuEditor initial={layout} items={items} />);
    await user.type(screen.getByPlaceholderText("New group name"), "Money");
    await user.click(screen.getByRole("button", { name: "Add group" }));
    expect(screen.getAllByLabelText("Group name").map((i) => (i as HTMLInputElement).value)).toContain("Money");
    await user.click(screen.getByRole("button", { name: /reset to default/i }));
    expect(saved()).toEqual({ reset: true });
  });
});
