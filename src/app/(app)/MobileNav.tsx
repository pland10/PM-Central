"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BRAND } from "@/config/brand";
import { Logo } from "@/components/Logo";
import { SidebarFooter } from "@/components/SidebarFooter";
import { useNavFold } from "@/components/NavSection";

// Mobile navigation: a hamburger button + slide-in drawer, shown only below the
// `md` breakpoint where the desktop sidebar is hidden. The server layout resolves
// which items are visible (feature flags + admin) and passes them in, so this
// stays the mobile presentation only and the nav contents have one source —
// including the Admin section. Headed sections fold like the desktop sidebar's,
// sharing its remembered open/closed choice (`open` = the saved state).

export type MobileNavItem = { href: string; label: string; icon: ReactNode };
export type MobileNavSection = { id: string | null; heading: string | null; open: boolean; items: MobileNavItem[] };

function NavIcon({ icon }: { icon: ReactNode }) {
  return (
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
      {icon}
    </svg>
  );
}

function DrawerLink({ item, onGo }: { item: MobileNavItem; onGo: () => void }) {
  return (
    <Link
      href={item.href}
      onClick={onGo}
      className="flex items-center gap-2.5 rounded-md px-3 py-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
    >
      <NavIcon icon={item.icon} />
      {item.label}
    </Link>
  );
}

function DrawerSection({ section, onGo }: { section: MobileNavSection & { heading: string }; onGo: () => void }) {
  const id = section.id ?? section.heading.toLowerCase();
  const [open, toggle] = useNavFold(id, section.open);
  return (
    <div className="mt-4 border-t pt-3" style={{ borderColor: "rgba(255,255,255,0.12)" }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={`mobile-nav-section-${id}`}
        className="mb-1.5 flex w-full items-center justify-between rounded px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400 transition-colors hover:text-white"
      >
        <span>{section.heading}</span>
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          className={`transition-transform ${open ? "" : "-rotate-90"}`}
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div id={`mobile-nav-section-${id}`}>
          {section.items.map((it) => (
            <DrawerLink key={it.href} item={it} onGo={onGo} />
          ))}
        </div>
      )}
    </div>
  );
}

export function MobileNav({
  sections,
  version,
  light = false,
}: {
  sections: MobileNavSection[];
  version: string;
  light?: boolean; // true on the colored env header (white trigger), else dark
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close on route change and lock body scroll while open.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`-ml-1 rounded-md p-1.5 md:hidden ${light ? "text-white" : "text-slate-700"}`}
        aria-label="Open navigation"
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
          <path d="M3 6h18M3 12h18M3 18h18" />
        </svg>
      </button>

      {open && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside
            className="absolute left-0 top-0 flex h-full w-64 flex-col text-slate-300 shadow-xl"
            style={{ backgroundColor: BRAND.colors.ink }}
          >
            <div
              className="flex h-14 shrink-0 items-center justify-between px-4"
              style={{ borderBottom: "1px solid rgba(255,255,255,0.10)" }}
            >
              <Link href="/" onClick={() => setOpen(false)}>
                <Logo dark className="h-9 w-auto max-w-[150px] object-contain" />
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation"
              >
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>

            <nav className="flex flex-col gap-0.5 overflow-y-auto p-3 text-sm">
              {sections.map((section, i) => {
                const close = () => setOpen(false);
                if (!section.heading) {
                  // An ungrouped item right after a group gets a divider (as on desktop).
                  const afterGroup = i > 0 && !!sections[i - 1].heading;
                  return (
                    <div
                      key={`s${i}`}
                      className={afterGroup ? "mt-2 border-t pt-2" : undefined}
                      style={afterGroup ? { borderColor: "rgba(255,255,255,0.12)" } : undefined}
                    >
                      {section.items.map((it) => (
                        <DrawerLink key={it.href} item={it} onGo={close} />
                      ))}
                    </div>
                  );
                }
                return <DrawerSection key={section.heading} section={{ ...section, heading: section.heading }} onGo={close} />;
              })}
            </nav>
            <SidebarFooter tagline={BRAND.tagline} version={version} />
          </aside>
        </div>
      )}
    </>
  );
}
