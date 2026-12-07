// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

import { MobileNav, type MobileNavSection } from "@/app/(app)/MobileNav";
import { NAV_SECTIONS_COOKIE } from "@/lib/sidebar";

const realLocation = window.location;
afterEach(() => {
  Object.defineProperty(window, "location", { value: realLocation, configurable: true });
});
beforeEach(() => {
  document.cookie = `${NAV_SECTIONS_COOKIE}=; path=/; max-age=0`;
});

const icon = <path d="M0 0" />;
const sections: MobileNavSection[] = [
  { id: null, heading: null, open: true, items: [{ href: "/", label: "Dashboard", icon }] },
  {
    id: "finance",
    heading: "Finance",
    open: true,
    items: [
      { href: "/invoicing", label: "Invoicing", icon },
      { href: "/accounting", label: "Accounting", icon },
    ],
  },
  { id: "property-data", heading: "Property Data", open: false, items: [{ href: "/properties", label: "Properties", icon }] },
  { id: null, heading: null, open: true, items: [{ href: "/notifications", label: "Notifications", icon }] },
  {
    id: "admin",
    heading: "Admin",
    open: true,
    items: [
      { href: "/admin/data", label: "Data sources", icon },
      { href: "/admin/menu", label: "Menu", icon },
    ],
  },
];

async function openDrawer() {
  const user = userEvent.setup();
  render(<MobileNav sections={sections} version="v1" />);
  await user.click(screen.getByRole("button", { name: /open navigation/i }));
  return { user, drawer: screen.getByRole("complementary") };
}

describe("MobileNav", () => {
  it("has a Refresh button and the version at the bottom of the drawer", async () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", { value: { ...realLocation, reload }, configurable: true });
    const user = userEvent.setup();
    render(<MobileNav sections={[]} version="v1.0.0 · 2df4cc3" />);

    await user.click(screen.getByRole("button", { name: /open navigation/i }));
    const drawer = screen.getByRole("complementary");
    expect(within(drawer).getByText("v1.0.0 · 2df4cc3")).toBeTruthy();

    await user.click(within(drawer).getByRole("button", { name: /refresh/i }));
    expect(reload).toHaveBeenCalledOnce();
  });

  it("section headings fold and unfold, like the desktop sidebar", async () => {
    const { user, drawer } = await openDrawer();
    const finance = within(drawer).getByRole("button", { name: "Finance" });
    expect(finance).toHaveAttribute("aria-expanded", "true");
    expect(within(drawer).getByRole("link", { name: /accounting/i })).toBeInTheDocument();

    await user.click(finance);
    expect(finance).toHaveAttribute("aria-expanded", "false");
    expect(within(drawer).queryByRole("link", { name: /accounting/i })).not.toBeInTheDocument();
    // Remembered in the same cookie the desktop sidebar uses.
    expect(document.cookie).toContain(NAV_SECTIONS_COOKIE);
    expect(decodeURIComponent(document.cookie)).toContain("finance");

    await user.click(finance);
    expect(within(drawer).getByRole("link", { name: /accounting/i })).toBeInTheDocument();
  });

  it("a section folded earlier starts folded", async () => {
    const { user, drawer } = await openDrawer();
    expect(within(drawer).queryByRole("link", { name: /properties/i })).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole("button", { name: "Property Data" }));
    expect(within(drawer).getByRole("link", { name: /properties/i })).toBeInTheDocument();
  });

  it("shows each menu item once — no hard-coded extras", async () => {
    const { drawer } = await openDrawer();
    expect(within(drawer).getAllByRole("link", { name: /notifications/i })).toHaveLength(1);
    expect(within(drawer).queryByRole("link", { name: /management/i })).not.toBeInTheDocument();
  });

  it("the Admin section lists what the layout passes (and folds)", async () => {
    const { user, drawer } = await openDrawer();
    expect(within(drawer).getByRole("link", { name: /menu/i })).toHaveAttribute("href", "/admin/menu");
    await user.click(within(drawer).getByRole("button", { name: "Admin" }));
    expect(within(drawer).queryByRole("link", { name: /data sources/i })).not.toBeInTheDocument();
  });
});
