import Link from "next/link";
import { cookies } from "next/headers";
import { BRAND } from "@/config/brand";
import { isFeatureEnabled, type FeatureKey } from "@/config/features";
import { getAccess } from "@/lib/access/access";
import { featureVisible } from "@/lib/access/catalog";
import { dataViewOf } from "@/lib/access/data-view";
import { DataViewProvider } from "@/components/DataViewContext";
import { PreviewBanner } from "@/components/PreviewBanner";
import { Logo } from "@/components/Logo";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { SignOutButton } from "@/components/SignOutButton";
import { ENV_INDICATOR, IDLE_LOGOUT_MINUTES } from "@/config/environment";
import { IdleLogout } from "@/components/IdleLogout";
import { MobileNav, type MobileNavSection } from "./MobileNav";
import { SidebarFooter } from "@/components/SidebarFooter";
import { TopRefreshButton } from "@/components/TopRefreshButton";
import { CollapsibleSidebar } from "@/components/CollapsibleSidebar";
import { NAV_SECTIONS_COOKIE, SIDEBAR_COOKIE, parseClosedSections, sectionId } from "@/lib/sidebar";
import { NavSection } from "@/components/NavSection";
import { appVersion } from "@/config/version";
import { PmCentralMark, PM_CENTRAL_NAME } from "@/components/PmCentralMark";
import { PageTitle } from "@/components/PageTitle";
import { initialsOf } from "@/lib/header";
import { ADMIN_NAV_ITEMS, NAV_ITEMS } from "@/components/nav-items";
import { reconcileMenu } from "@/lib/menu-layout";
import { getSavedMenu } from "@/lib/menu-layout-db";

const nav = NAV_ITEMS;

// Sidebar layout: a sequence of standalone items and labeled groups, arranged
// in Admin → Menu (src/lib/menu-layout.ts). Items are referenced by feature key
// so the icon definitions (src/components/nav-items.tsx) stay the single source.
const navByFeature = Object.fromEntries(nav.map((i) => [i.feature, i])) as Record<
  FeatureKey,
  (typeof nav)[number]
>;

type NavEntry = { item: FeatureKey } | { heading: string; items: FeatureKey[] };

function NavLink({ item }: { item: { href: string; label: string; icon: React.ReactNode } }) {
  return (
    <Link
      href={item.href}
      title={item.label}
      aria-label={item.label}
      className="flex items-center gap-2.5 rounded-md px-3 py-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="shrink-0"
        style={{ color: BRAND.colors.primary }}
        aria-hidden="true"
      >
        {item.icon}
      </svg>
      <span className="nav-label">{item.label}</span>
    </Link>
  );
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  // Desktop sidebar collapsed to icons? (set by its toggle; read here so the
  // first paint is already the right width)
  const jar = await cookies();
  const sidebarCollapsed = jar.get(SIDEBAR_COOKIE)?.value === "collapsed";
  // Headed sections (Property Data, Admin…) the user folded away.
  const closedSections = parseClosedSections(jar.get(NAV_SECTIONS_COOKIE)?.value);
  const sectionOpen = (heading: string) => !closedSections.includes(sectionId(heading));

  // A module shows when its feature flag is on AND the person's access allows
  // it (Admin → Access; src/lib/access).
  const access = await getAccess();
  // Order and groups from Admin → Menu (default if nothing saved).
  const navLayout = reconcileMenu(await getSavedMenu(), nav.map((n) => n.feature)).entries as NavEntry[];
  const canSee = (feature: FeatureKey) => isFeatureEnabled(feature) && featureVisible(feature, (area) => access.can(area));

  // Names for the top bar's "/ Page" (menu items + the admin pages).
  const pageLinks = [
    ...nav.filter((n) => canSee(n.feature)).map((n) => ({ href: n.href, label: n.label })),
    { href: "/admin/data", label: "Data sources" },
    { href: "/admin/transaction-filters", label: "Transaction filters" },
    { href: "/admin/transaction-categories", label: "Transaction categories" },
    { href: "/admin/preventive", label: "Preventive maintenance" },
    { href: "/admin/meeting-topics", label: "Meeting topics" },
    { href: "/admin/property-order", label: "Property order" },
    { href: "/admin/reminder-template", label: "Rent reminder email" },
    { href: "/admin/rent-deposit-email", label: "Rent deposit email" },
    { href: "/admin/resend-notes", label: "Resend note emails" },
    { href: "/admin/access", label: "Access" },
    { href: "/admin/menu", label: "Menu" },
  ];

  // The Admin section (pinned at the bottom of both menus).
  const adminItems = ADMIN_NAV_ITEMS.filter((a) =>
    a.need === "admin" ? access.can("admin") : access.can("admin.access", "edit")
  );

  // Same visible nav the desktop sidebar renders, for the mobile drawer —
  // groups fold the same way and share the remembered open/closed state.
  const mobileSections = navLayout
    .map((entry): MobileNavSection | null => {
      if ("item" in entry) {
        const it = navByFeature[entry.item];
        if (!it || !canSee(it.feature)) return null;
        return { id: null, heading: null, open: true, items: [{ href: it.href, label: it.label, icon: it.icon }] };
      }
      const items = entry.items
        .map((f) => navByFeature[f])
        .filter((it) => it && canSee(it.feature))
        .map((it) => ({ href: it.href, label: it.label, icon: it.icon }));
      const id = sectionId(entry.heading);
      return items.length ? { id, heading: entry.heading, open: sectionOpen(entry.heading), items } : null;
    })
    .filter((s): s is MobileNavSection => s !== null);
  if (adminItems.length) {
    mobileSections.push({
      id: sectionId("Admin"),
      heading: "Admin",
      open: sectionOpen("Admin"),
      items: adminItems.map(({ href, label, icon }) => ({ href, label, icon })),
    });
  }

  return (
    <div className="flex h-screen overflow-hidden">
      {user && IDLE_LOGOUT_MINUTES > 0 && <IdleLogout minutes={IDLE_LOGOUT_MINUTES} />}
      {/* Sidebar — colors come straight from the brand config (inline, so they
          never depend on the CSS build). */}
      <CollapsibleSidebar
        initialCollapsed={sidebarCollapsed}
        style={{ backgroundColor: BRAND.colors.ink }}
        footer={<SidebarFooter tagline={BRAND.tagline} version={appVersion()} />}
      >
        <Link
          href="/"
          className="flex h-14 items-center gap-2.5 px-4 transition-colors hover:bg-white/5"
          style={{ borderBottom: "1px solid rgba(255,255,255,0.10)" }}
        >
          {/* Dark wordmark already includes the brand name, so no separate text. */}
          <Logo dark className="nav-label h-9 w-auto max-w-[180px] object-contain" />
          <span className="nav-collapsed-only">
            <PmCentralMark size={30} decorative houseColor="#FFFFFF" />
          </span>
        </Link>
        <nav className="flex flex-col gap-0.5 p-3 text-sm">
          {navLayout.map((entry, i) => {
            if ("item" in entry) {
              const item = navByFeature[entry.item];
              if (!item || !canSee(item.feature)) return null;
              // An ungrouped item right after a group gets a divider, so it
              // doesn't read as part of that group.
              const afterGroup = i > 0 && "heading" in navLayout[i - 1];
              return afterGroup ? (
                <div key={item.href} className="mt-2 border-t pt-2" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
                  <NavLink item={item} />
                </div>
              ) : (
                <NavLink key={item.href} item={item} />
              );
            }
            const groupItems = entry.items
              .map((f) => navByFeature[f])
              .filter((it) => it && canSee(it.feature));
            if (groupItems.length === 0) return null;
            return (
              <NavSection
                key={entry.heading}
                id={sectionId(entry.heading)}
                heading={entry.heading}
                initialOpen={sectionOpen(entry.heading)}
              >
                {groupItems.map((it) => (
                  <NavLink key={it.href} item={it} />
                ))}
              </NavSection>
            );
          })}
          {/* Notifications and Management are regular menu items now (Admin → Menu);
              only the Admin section stays pinned at the bottom (NavSection draws its
              own divider line). */}
          {adminItems.length > 0 && (
            <NavSection id={sectionId("Admin")} heading="Admin" initialOpen={sectionOpen("Admin")}>
              {adminItems.map((it) => (
                <NavLink key={it.href} item={it} />
              ))}
            </NavSection>
          )}
        </nav>
      </CollapsibleSidebar>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        {access.preview && <PreviewBanner email={access.preview.email} roleName={access.preview.roleName} />}
        {/* Top bar: dark like the sidebar so the app reads as one frame (the
            env indicator still recolors it on dev/staging). Left: the product
            mark + name and the current page; right: who's signed in. */}
        <header
          className="flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 sm:px-6"
          style={
            ENV_INDICATOR
              ? { backgroundColor: ENV_INDICATOR.bg, borderColor: ENV_INDICATOR.bg }
              : { backgroundColor: BRAND.colors.ink, borderColor: "rgba(255,255,255,0.10)" }
          }
        >
          <div className="flex min-w-0 items-center gap-3">
            <MobileNav sections={mobileSections} version={appVersion()} light />
            {ENV_INDICATOR && (
              <span
                className="rounded px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider"
                style={{ backgroundColor: ENV_INDICATOR.fg, color: ENV_INDICATOR.bg }}
              >
                {ENV_INDICATOR.label}
              </span>
            )}
            <Link href="/" className="flex shrink-0 items-center gap-2" aria-label={`${PM_CENTRAL_NAME} home`}>
              <PmCentralMark size={28} decorative houseColor="#FFFFFF" />
              {/* Hidden on phones so the user's name and Sign out fit the bar. */}
              <span className="hidden text-[17px] tracking-tight text-white sm:inline">
                <span className="font-bold">PM</span> Central
              </span>
            </Link>
            <div className="hidden min-w-0 items-center gap-2 md:flex">
              <PageTitle pages={pageLinks} />
            </div>
          </div>
          {user ? (
            <div className="flex shrink-0 items-center gap-3">
              <TopRefreshButton />
              <div className="text-right leading-tight">
                <div className="text-sm font-medium text-white">{user.name}</div>
                {user.role !== "user" && (
                  <div className="text-[11px] uppercase tracking-wide text-white/60">{user.role}</div>
                )}
              </div>
              <div
                className="hidden h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[13px] font-semibold text-white sm:flex"
                aria-hidden="true"
              >
                {initialsOf(user.name ?? user.email ?? "")}
              </div>
              <SignOutButton dark />
            </div>
          ) : (
            <div className="flex shrink-0 items-center gap-3">
              <TopRefreshButton />
              <div className="text-sm font-medium text-white">pland10</div>
            </div>
          )}
        </header>
        {/* Padding lives inside the scroller (not on it) so sticky table headers
            pin flush to the top edge instead of 1.5rem below it. */}
        <main className="flex-1 overflow-y-auto">
          <div className="p-4 sm:p-6">
            <DataViewProvider value={dataViewOf(access)}>{children}</DataViewProvider>
          </div>
        </main>
      </div>
    </div>
  );
}
