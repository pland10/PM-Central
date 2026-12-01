import Link from "next/link";
import { cookies } from "next/headers";
import { BRAND } from "@/config/brand";
import { isFeatureEnabled, type FeatureKey } from "@/config/features";
import { getAccess } from "@/lib/access/access";
import { FEATURE_AREA } from "@/lib/access/catalog";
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
import { CollapsibleSidebar } from "@/components/CollapsibleSidebar";
import { NAV_SECTIONS_COOKIE, SIDEBAR_COOKIE, parseClosedSections, sectionId } from "@/lib/sidebar";
import { NavSection } from "@/components/NavSection";
import { appVersion } from "@/config/version";
import { PmCentralMark, PM_CENTRAL_NAME } from "@/components/PmCentralMark";
import { PageTitle } from "@/components/PageTitle";
import { initialsOf } from "@/lib/header";
import { NAV_ITEMS } from "@/components/nav-items";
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

function NavLink({ item }: { item: (typeof nav)[number] }) {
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
  const canSee = (feature: FeatureKey) => isFeatureEnabled(feature) && access.can(FEATURE_AREA[feature]);

  // Names for the top bar's "/ Page" (menu items + the admin pages).
  const pageLinks = [
    ...nav.filter((n) => canSee(n.feature)).map((n) => ({ href: n.href, label: n.label })),
    { href: "/notifications", label: "Notifications" },
    { href: "/management", label: "Management" },
    { href: "/admin/data", label: "Data sources" },
    { href: "/admin/transaction-filters", label: "Transaction filters" },
    { href: "/admin/transaction-categories", label: "Transaction categories" },
    { href: "/admin/preventive", label: "Preventive maintenance" },
    { href: "/admin/meeting-topics", label: "Meeting topics" },
    { href: "/admin/property-order", label: "Property order" },
    { href: "/admin/reminder-template", label: "Rent reminder email" },
    { href: "/admin/access", label: "Access" },
    { href: "/admin/menu", label: "Menu" },
  ];

  // Same visible nav the desktop sidebar renders, flattened for the mobile drawer.
  const mobileSections = navLayout
    .map((entry): MobileNavSection | null => {
      if ("item" in entry) {
        const it = navByFeature[entry.item];
        if (!it || !canSee(it.feature)) return null;
        return { heading: null, items: [{ href: it.href, label: it.label, icon: it.icon }] };
      }
      const items = entry.items
        .map((f) => navByFeature[f])
        .filter((it) => it && canSee(it.feature))
        .map((it) => ({ href: it.href, label: it.label, icon: it.icon }));
      return items.length ? { heading: entry.heading, items } : null;
    })
    .filter((s): s is MobileNavSection => s !== null);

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
          {navLayout.map((entry) => {
            if ("item" in entry) {
              const item = navByFeature[entry.item];
              if (!item || !canSee(item.feature)) return null;
              return <NavLink key={item.href} item={item} />;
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
          <div className="mt-4 border-t pt-3" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
            <Link
              href="/notifications"
              title="Notifications"
              aria-label="Notifications"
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
                <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
              </svg>
              <span className="nav-label">Notifications</span>
            </Link>
          </div>
          {access.can("management") && (
            <div className="mt-4 border-t pt-3" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
              <Link
                href="/management"
                title="Management"
                aria-label="Management"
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
                  <path d="M3 3v18h18" />
                  <rect x="7" y="12" width="3" height="6" rx="0.5" />
                  <rect x="12" y="8" width="3" height="10" rx="0.5" />
                  <rect x="17" y="4" width="3" height="14" rx="0.5" />
                </svg>
                <span className="nav-label">Management</span>
              </Link>
            </div>
          )}
          {(access.can("admin") || access.can("admin.access", "edit")) && (
            <NavSection id={sectionId("Admin")} heading="Admin" initialOpen={sectionOpen("Admin")}>
              {access.can("admin") && (
                <>
              <Link
                href="/admin/data"
                title="Data sources"
                aria-label="Data sources"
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
                  <ellipse cx="12" cy="5" rx="9" ry="3" />
                  <path d="M3 5v14a9 3 0 0 0 18 0V5" />
                  <path d="M3 12a9 3 0 0 0 18 0" />
                </svg>
                <span className="nav-label">Data sources</span>
              </Link>
              <Link
                href="/admin/transaction-filters"
                title="Transaction filters"
                aria-label="Transaction filters"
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
                  <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
                </svg>
                <span className="nav-label">Transaction filters</span>
              </Link>
              <Link
                href="/admin/transaction-categories"
                title="Transaction categories"
                aria-label="Transaction categories"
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
                  <path d="M12 2H2v10l9.29 9.29a1 1 0 0 0 1.42 0l8.58-8.58a1 1 0 0 0 0-1.42z" />
                  <circle cx="7" cy="7" r="1.5" />
                </svg>
                <span className="nav-label">Transaction categories</span>
              </Link>
              <Link
                href="/admin/preventive"
                title="Preventive maintenance"
                aria-label="Preventive maintenance"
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
                  <path d="M3 3v18h18" />
                  <path d="M18.7 8a4 4 0 0 0-5.7 5.7l-8 8" />
                  <circle cx="18" cy="7" r="1" />
                </svg>
                <span className="nav-label">Preventive maintenance</span>
              </Link>
              <Link
                href="/admin/meeting-topics"
                title="Meeting topics"
                aria-label="Meeting topics"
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
                  <path d="M8 6h13M8 12h13M8 18h13" />
                  <path d="M3 6h.01M3 12h.01M3 18h.01" />
                </svg>
                <span className="nav-label">Meeting topics</span>
              </Link>
              <Link
                href="/admin/property-order"
                title="Property order"
                aria-label="Property order"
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
                  <path d="M3 6h.01M3 12h.01M3 18h.01" />
                  <path d="M8 6h13M8 12h9M8 18h13" />
                  <path d="M16 15l2 2 2-2" />
                </svg>
                <span className="nav-label">Property order</span>
              </Link>
              <Link
                href="/admin/reminder-template"
                title="Rent reminder email"
                aria-label="Rent reminder email"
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
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-10 5L2 7" />
                </svg>
                <span className="nav-label">Rent reminder email</span>
              </Link>
              <Link
                href="/admin/menu"
                title="Menu"
                aria-label="Menu"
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
                  <path d="M4 6h16M4 12h10M4 18h16" />
                </svg>
                <span className="nav-label">Menu</span>
              </Link>
                </>
              )}
              {access.can("admin.access", "edit") && (
              <Link
                href="/admin/access"
                title="Access"
                aria-label="Access"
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
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                <span className="nav-label">Access</span>
              </Link>
              )}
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
            <MobileNav sections={mobileSections} isAdmin={access.can("admin")} version={appVersion()} light />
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
            <div className="text-sm font-medium text-white">pland10</div>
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
