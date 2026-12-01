// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccessManager, type AccessData } from "@/app/(app)/admin/access/AccessManager";

const data = (over: Partial<AccessData> = {}): AccessData => ({
  catalog: [
    { key: "properties", section: "Sections", label: "Properties", levels: ["view"], legacy: "all" },
    { key: "data.tenantNames", section: "Sensitive data", label: "Tenant names", levels: ["view"], sensitive: true, legacy: "all" },
    { key: "data.tenantContact", section: "Sensitive data", label: "Tenant email & phone", parent: "data.tenantNames", levels: ["view"], sensitive: true, legacy: "all" },
  ],
  roles: [{ id: "office", name: "Office staff", description: "", grants: { properties: "view" }, users: 1 }],
  users: [
    { email: "pam@pmi.com", name: "Pam", lastSignIn: null, roleId: "office", owner: false },
    { email: "paul@pmi.com", name: "Paul", lastSignIn: null, roleId: null, owner: true },
  ],
  audit: [],
  enforce: false,
  enforcementReady: false,
  ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const posted = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST").map((c) => JSON.parse(c[1].body));

describe("Admin → Access", () => {
  it("People: changing someone's role saves it", async () => {
    const user = userEvent.setup();
    render(<AccessManager initial={data()} />);
    await user.selectOptions(screen.getByLabelText("Role for Pam"), "");
    expect(posted()).toContainEqual({ action: "setUserRole", email: "pam@pmi.com", roleId: null });
  });

  it("People: owners are marked as always having full access", () => {
    render(<AccessManager initial={data()} />);
    const row = screen.getByText("Paul").closest("tr")!;
    expect(within(row).getByText(/owner · full access/i)).toBeInTheDocument();
  });

  it("Roles: edit cells in the grid, then save the role", async () => {
    const user = userEvent.setup();
    render(<AccessManager initial={data()} />);
    await user.click(screen.getByRole("tab", { name: "Roles" }));
    await user.selectOptions(screen.getByLabelText("Office staff: Tenant names"), "view");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(posted()).toContainEqual({
      action: "saveRole",
      role: { id: "office", name: "Office staff", description: "", grants: { properties: "view", "data.tenantNames": "view" } },
    });
  });

  it("Roles: a sub-area is greyed out while its parent is none", async () => {
    const user = userEvent.setup();
    render(<AccessManager initial={data()} />);
    await user.click(screen.getByRole("tab", { name: "Roles" }));
    expect(screen.getByLabelText("Office staff: Tenant email & phone")).toBeDisabled();
  });

  it("Roles: offers starter roles when there are none", async () => {
    const user = userEvent.setup();
    render(<AccessManager initial={data({ roles: [] })} />);
    await user.click(screen.getByRole("tab", { name: "Roles" }));
    await user.click(screen.getByRole("button", { name: /add starter roles/i }));
    expect(posted()).toContainEqual({ action: "seed" });
  });

  it("Settings: enforcement can't be switched on until it's ready", async () => {
    const user = userEvent.setup();
    render(<AccessManager initial={data()} />);
    await user.click(screen.getByRole("tab", { name: "Settings" }));
    expect(screen.getByRole("button", { name: /turn on enforcement/i })).toBeDisabled();
  });

  it("People: Preview starts a preview of that person and opens the app as them", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const user = userEvent.setup();
    render(<AccessManager initial={data()} />);
    await user.click(screen.getByRole("button", { name: "Preview as Pam" }));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/access/preview",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "pam@pmi.com" }) })
    );
    expect(assign).toHaveBeenCalledWith("/");
    // owners always see everything — nothing to preview
    expect(screen.queryByRole("button", { name: "Preview as Paul" })).not.toBeInTheDocument();
  });
});
