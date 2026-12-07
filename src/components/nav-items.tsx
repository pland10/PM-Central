import type { FeatureKey } from "@/config/features";

// Every sidebar module: link, label and icon. The order and grouping come from
// Admin → Menu (src/lib/menu-layout.ts); who sees each one from feature flags +
// Admin → Access. Icons are Lucide-style (24x24 stroke), colored from the brand
// config so a re-skin recolors them automatically.
export const NAV_ITEMS: { href: string; label: string; feature: FeatureKey; icon: React.ReactNode }[] = [
  {
    href: "/",
    label: "Dashboard",
    feature: "dashboard",
    icon: (
      <>
        <rect x="3" y="3" width="7" height="9" rx="1" />
        <rect x="14" y="3" width="7" height="5" rx="1" />
        <rect x="14" y="12" width="7" height="9" rx="1" />
        <rect x="3" y="16" width="7" height="5" rx="1" />
      </>
    ),
  },
  {
    href: "/calendar",
    label: "Calendar",
    feature: "calendar",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </>
    ),
  },
  {
    href: "/meetings",
    label: "Meetings",
    feature: "meetings",
    icon: (
      <>
        <path d="M14 3v4a1 1 0 0 0 1 1h4" />
        <path d="M17 21H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7l5 5v11a2 2 0 0 1-2 2z" />
        <path d="M9 13h6M9 17h4" />
      </>
    ),
  },
  {
    href: "/properties",
    label: "Properties",
    feature: "properties",
    icon: (
      <>
        <rect x="4" y="2" width="16" height="20" rx="2" />
        <path d="M9 22v-4h6v4" />
        <path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" />
      </>
    ),
  },
  {
    href: "/squatter-watch",
    label: "Squatter Watch",
    feature: "squatterWatch",
    icon: (
      <>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ),
  },
  {
    href: "/portfolios",
    label: "Portfolios",
    feature: "portfolios",
    icon: (
      <>
        <rect x="2" y="7" width="20" height="14" rx="2" />
        <path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" />
      </>
    ),
  },
  {
    href: "/leases",
    label: "Leases",
    feature: "leases",
    icon: (
      <>
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <path d="M14 2v6h6" />
        <path d="M16 13H8M16 17H8M10 9H8" />
      </>
    ),
  },
  {
    href: "/tenants",
    label: "Tenants",
    feature: "tenants",
    icon: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </>
    ),
  },
  {
    href: "/work-orders",
    label: "Work Orders",
    feature: "workOrders",
    icon: (
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    ),
  },
  {
    href: "/maintenance",
    label: "Maintenance",
    feature: "maintenance",
    icon: (
      <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
    ),
  },
  {
    href: "/showings",
    label: "Showings",
    feature: "showings",
    icon: (
      <>
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
        <path d="m9 16 2 2 4-4" />
      </>
    ),
  },
  {
    href: "/search",
    label: "Search Communications",
    feature: "search",
    icon: (
      <>
        <circle cx="11" cy="11" r="8" />
        <path d="m21 21-4.3-4.3" />
      </>
    ),
  },
  {
    href: "/team-comms",
    label: "Team Comms",
    feature: "teamComms",
    icon: (
      <>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        <path d="M8 9h8M8 13h5" />
      </>
    ),
  },
  {
    href: "/inspections",
    label: "Inspections",
    feature: "inspections",
    icon: (
      <>
        <rect x="8" y="2" width="8" height="4" rx="1" />
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        <path d="m9 14 2 2 4-4" />
      </>
    ),
  },
  {
    href: "/invoicing",
    label: "Invoicing",
    feature: "invoicing",
    icon: (
      <>
        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1-2-1Z" />
        <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
        <path d="M12 17.5v-11" />
      </>
    ),
  },
  {
    href: "/security-deposits",
    label: "Security Deposits",
    feature: "securityDeposits",
    icon: (
      <>
        <rect x="2" y="7" width="20" height="14" rx="2" />
        <path d="M2 11h20M7 15h4" />
      </>
    ),
  },
  {
    href: "/accounting",
    label: "Accounting",
    feature: "accounting",
    icon: (
      <>
        <line x1="3" x2="21" y1="22" y2="22" />
        <line x1="6" x2="6" y1="18" y2="11" />
        <line x1="10" x2="10" y1="18" y2="11" />
        <line x1="14" x2="14" y1="18" y2="11" />
        <line x1="18" x2="18" y1="18" y2="11" />
        <polygon points="12 2 20 7 4 7" />
      </>
    ),
  },
  {
    href: "/management",
    label: "Management",
    feature: "management",
    icon: (
      <>
        <path d="M3 3v18h18" />
        <rect x="7" y="12" width="3" height="6" rx="0.5" />
        <rect x="12" y="8" width="3" height="10" rx="0.5" />
        <rect x="17" y="4" width="3" height="14" rx="0.5" />
      </>
    ),
  },
  {
    href: "/notifications",
    label: "Notifications",
    feature: "notifications",
    icon: (
      <>
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </>
    ),
  },
];


// Admin pages, pinned in their own "Admin" section at the bottom of the menu
// (desktop sidebar and mobile drawer). `need`: "admin" = admins; "accessEdit" =
// whoever may edit Admin → Access.
export const ADMIN_NAV_ITEMS: { href: string; label: string; need: "admin" | "accessEdit"; icon: React.ReactNode }[] = [
  {
    href: "/admin/data",
    label: "Data sources",
    need: "admin",
    icon: (
      <>
        <ellipse cx="12" cy="5" rx="9" ry="3" />
        <path d="M3 5v14a9 3 0 0 0 18 0V5" />
        <path d="M3 12a9 3 0 0 0 18 0" />
      </>
    ),
  },
  {
    href: "/admin/transaction-filters",
    label: "Transaction filters",
    need: "admin",
    icon: (
      <>
        <path d="M22 3H2l8 9.46V19l4 2v-8.54L22 3z" />
      </>
    ),
  },
  {
    href: "/admin/transaction-categories",
    label: "Transaction categories",
    need: "admin",
    icon: (
      <>
        <path d="M12 2H2v10l9.29 9.29a1 1 0 0 0 1.42 0l8.58-8.58a1 1 0 0 0 0-1.42z" />
        <circle cx="7" cy="7" r="1.5" />
      </>
    ),
  },
  {
    href: "/admin/preventive",
    label: "Preventive maintenance",
    need: "admin",
    icon: (
      <>
        <path d="M3 3v18h18" />
        <path d="M18.7 8a4 4 0 0 0-5.7 5.7l-8 8" />
        <circle cx="18" cy="7" r="1" />
      </>
    ),
  },
  {
    href: "/admin/meeting-topics",
    label: "Meeting topics",
    need: "admin",
    icon: (
      <>
        <path d="M8 6h13M8 12h13M8 18h13" />
        <path d="M3 6h.01M3 12h.01M3 18h.01" />
      </>
    ),
  },
  {
    href: "/admin/property-order",
    label: "Property order",
    need: "admin",
    icon: (
      <>
        <path d="M3 6h.01M3 12h.01M3 18h.01" />
        <path d="M8 6h13M8 12h9M8 18h13" />
        <path d="M16 15l2 2 2-2" />
      </>
    ),
  },
  {
    href: "/admin/reminder-template",
    label: "Rent reminder email",
    need: "admin",
    icon: (
      <>
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="m22 7-10 5L2 7" />
      </>
    ),
  },
  {
    href: "/admin/rent-deposit-email",
    label: "Rent deposit email",
    need: "admin",
    icon: (
      <>
        <rect x="2" y="6" width="20" height="12" rx="2" />
        <circle cx="12" cy="12" r="2" />
        <path d="M6 12h.01M18 12h.01" />
      </>
    ),
  },
  {
    href: "/admin/resend-notes",
    label: "Resend note emails",
    need: "admin",
    icon: (
      <>
        <path d="M22 7 12 13 2 7" />
        <rect x="2" y="4" width="20" height="16" rx="2" />
        <path d="M16 17h6m-3-3 3 3-3 3" />
      </>
    ),
  },
  {
    href: "/admin/menu",
    label: "Menu",
    need: "admin",
    icon: (
      <>
        <path d="M4 6h16M4 12h10M4 18h16" />
      </>
    ),
  },
  {
    href: "/admin/access",
    label: "Access",
    need: "accessEdit",
    icon: (
      <>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </>
    ),
  },
];
