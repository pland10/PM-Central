import type { FeatureKey } from "@/config/features";
import type { Area } from "@/lib/access/policy";

// Everything that can be secured, shown as rows in Admin → Access.
//
// Two kinds of rows:
//   - Sections: pages in the sidebar (view = open it, edit = change things there).
//   - Sensitive data: kinds of data that show up in many sections (tenant
//     contact info appears on Properties, Tenants, Leases, the Dashboard,
//     Meetings, Inspections, Search and the Excel exports). Granted once, they
//     apply everywhere — so "can see properties but not tenant info" is one
//     setting, and a page can't leak it by forgetting a check of its own.
// Plus a few specific actions.
//
// `legacy` is who has the area while enforcement is off (the app's rules
// before Access existed). `sensitive` areas are none unless a role grants them.

// Every page, API and sensitive data type now checks access, so an owner may
// switch enforcement on in Admin → Access → Settings (it stays off until then).
// Set false to force the old rules regardless of the stored switch.
export const ENFORCEMENT_READY = true;

const all = "all" as const;
const admin = "admin" as const;

export const CATALOG: Area[] = [
  // ── Sections ─────────────────────────────────────────────────────────────
  { key: "dashboard", section: "Sections", label: "Dashboard", levels: ["view"], legacy: all },
  { key: "properties", section: "Sections", label: "Properties", description: "Property list and property pages", levels: ["view"], legacy: all },
  { key: "portfolios", section: "Sections", label: "Portfolios", levels: ["view"], legacy: all },
  { key: "leases", section: "Sections", label: "Leases", levels: ["view"], legacy: all },
  { key: "tenants", section: "Sections", label: "Tenants", levels: ["view"], legacy: all },
  { key: "squatterWatch", section: "Sections", label: "Squatter Watch", levels: ["view"], legacy: all },
  { key: "securityDeposits", section: "Sections", label: "Security Deposits", levels: ["view"], legacy: all },
  { key: "maintenance", section: "Sections", label: "Maintenance / Work Orders", description: "Edit = create work orders, assign techs, add notes", levels: ["view", "edit"], legacy: all },
  { key: "maintenance.schedule", section: "Sections", label: "Work order calendar", description: "View = see the Maintenance calendar; Edit = assign people and schedule times", parent: "maintenance", levels: ["view", "edit"], legacy: all },
  { key: "showings", section: "Sections", label: "Showings", levels: ["view"], legacy: all },
  { key: "inspections", section: "Sections", label: "Inspections", description: "Edit = create, edit, resolve and send inspections", levels: ["view", "edit"], legacy: all },
  { key: "invoicing", section: "Sections", label: "Invoicing", description: "Invoices, customers, billing, receipts", levels: ["view", "edit"], legacy: all },
  { key: "accounting", section: "Sections", label: "Accounting", description: "Bank & card transactions, Rentvine cash, owner draws", levels: ["view", "edit"], sensitive: true, legacy: "accounting" },
  { key: "calendar", section: "Sections", label: "Calendar", description: "Edit = tick off tasks", levels: ["view", "edit"], legacy: all },
  { key: "meetings", section: "Sections", label: "Meetings", description: "Edit = write meeting notes", levels: ["view", "edit"], legacy: all },
  { key: "search", section: "Sections", label: "Search Communications", description: "All LeadSimple / RingCentral messages and calls", levels: ["view"], legacy: all },
  { key: "teamComms", section: "Sections", label: "Team Comms", description: "Internal RingCentral threads", levels: ["view"], legacy: all },
  { key: "management", section: "Sections", label: "Management dashboard", levels: ["view"], sensitive: true, legacy: admin },

  // ── Sensitive data (applies in every section) ────────────────────────────
  { key: "data.tenantNames", section: "Sensitive data", label: "Tenant names", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.tenantContact", section: "Sensitive data", label: "Tenant email & phone", parent: "data.tenantNames", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.tenantMoney", section: "Sensitive data", label: "Tenant balances & payments", description: "Balances, delinquency, payments, NSF / returns, deposits", parent: "data.tenantNames", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.leaseTerms", section: "Sensitive data", label: "Rent & lease terms", description: "Rent amounts, rent roll, lease dates", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.ownerNames", section: "Sensitive data", label: "Owner names", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.ownerContact", section: "Sensitive data", label: "Owner email & phone", parent: "data.ownerNames", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.prospects", section: "Sensitive data", label: "Prospect contact info", description: "Showing leads: name, phone, email, pre-screen answers", levels: ["view"], sensitive: true, legacy: all },
  { key: "data.export", section: "Sensitive data", label: "Excel exports", description: "Download tables to Excel", levels: ["view"], sensitive: true, legacy: all },

  // ── Actions ──────────────────────────────────────────────────────────────
  { key: "actions.rentReminders", section: "Actions", label: "Send rent reminders to tenants", levels: ["edit"], sensitive: true, legacy: all },
  { key: "actions.ownerInspectionEmail", section: "Actions", label: "Send inspection summaries to owners", description: "Email an inspection summary to the property's owners from Rentvine (the office gets a copy)", levels: ["edit"], sensitive: true, legacy: admin },
  { key: "accounting.approve", section: "Actions", label: "Approve owner draws", parent: "accounting", levels: ["edit"], sensitive: true, legacy: "approver" },
  { key: "actions.delete", section: "Actions", label: "Delete records & moderate notes", description: "Delete inspections, photos, receipts; edit or delete other people's notes", levels: ["edit"], sensitive: true, legacy: admin },

  // ── Admin ────────────────────────────────────────────────────────────────
  { key: "admin", section: "Admin", label: "Admin pages & settings", description: "Admin pages, plus admin settings inside sections: calendar setup, inspection settings, strategic topics, bank filters, editing others' inspections", levels: ["view", "edit"], sensitive: true, legacy: admin },
  { key: "admin.access", section: "Admin", label: "Manage access", description: "This page: roles and who has them", levels: ["edit"], sensitive: true, legacy: admin },
];

export const AREA_KEYS = new Set(CATALOG.map((a) => a.key));

// Sidebar module (src/config/features.ts) → the area that decides who sees it;
// null = everyone signed in (Notifications: each person's own settings).
export const FEATURE_AREA: Record<FeatureKey, string | null> = {
  dashboard: "dashboard",
  properties: "properties",
  squatterWatch: "squatterWatch",
  portfolios: "portfolios",
  leases: "leases",
  tenants: "tenants",
  workOrders: "maintenance",
  maintenance: "maintenance",
  showings: "showings",
  search: "search",
  teamComms: "teamComms",
  inspections: "inspections",
  invoicing: "invoicing",
  securityDeposits: "securityDeposits",
  accounting: "accounting",
  calendar: "calendar",
  meetings: "meetings",
  notifications: null,
  management: "management",
};

// May this person see a sidebar module? (Feature flags are checked separately.)
export function featureVisible(feature: FeatureKey, can: (area: string) => boolean): boolean {
  const area = FEATURE_AREA[feature];
  return area === null || can(area);
}

// Starter roles (Admin → Access → "Add starter roles"): a first cut to edit.
export const STARTER_ROLES: Array<{ id: string; name: string; description: string; grants: Record<string, "view" | "edit"> }> = [
  {
    id: "admin",
    name: "Admin",
    description: "Everything",
    grants: Object.fromEntries(CATALOG.map((a) => [a.key, a.levels.includes("edit") ? "edit" : "view"])),
  },
  {
    id: "office",
    name: "Office staff",
    description: "Day-to-day property management, no company financials",
    grants: {
      dashboard: "view", properties: "view", portfolios: "view", leases: "view", tenants: "view", squatterWatch: "view",
      securityDeposits: "view", maintenance: "edit", showings: "view", inspections: "view", invoicing: "edit",
      calendar: "edit", meetings: "edit", search: "view", teamComms: "view",
      "data.tenantNames": "view", "data.tenantContact": "view", "data.tenantMoney": "view", "data.leaseTerms": "view",
      "data.ownerNames": "view", "data.ownerContact": "view", "data.prospects": "view", "data.export": "view",
      "actions.rentReminders": "edit",
    },
  },
  {
    id: "accounting",
    name: "Accounting",
    description: "Accounting plus read-only property data",
    grants: {
      dashboard: "view", properties: "view", portfolios: "view", leases: "view", tenants: "view", securityDeposits: "view",
      maintenance: "view", invoicing: "edit", accounting: "edit", calendar: "edit", meetings: "view",
      "data.tenantNames": "view", "data.tenantMoney": "view", "data.leaseTerms": "view", "data.ownerNames": "view",
      "data.ownerContact": "view", "data.export": "view",
    },
  },
  {
    id: "inspector",
    name: "Inspector",
    description: "Inspections and the properties they're at; no tenant contact or money",
    grants: { properties: "view", inspections: "edit", maintenance: "view", "data.tenantNames": "view" },
  },
  {
    id: "external",
    name: "External / limited",
    description: "Sees nothing until you add areas",
    grants: {},
  },
];
