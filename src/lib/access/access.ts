import { cache } from "react";
import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { getCurrentUser, type AppUser } from "@/lib/auth/supabase-server";
import { canAccessAccounting, canApproveOwnerDraws } from "@/lib/accounting-access";
import { getEnforcement, getUserGrants } from "@/lib/access/access-db";
import { CATALOG, ENFORCEMENT_READY } from "@/lib/access/catalog";
import { atLeast, levelFor, type Area, type Level } from "@/lib/access/policy";
import { dataViewOf, type DataView } from "@/lib/access/data-view";

// What the signed-in person may see and change. One check everywhere:
//   const access = await getAccess();  access.can("properties.owners")
//
// Modes:
//   full      Owners (ACCESS_OWNER_EMAILS, or admins until that's set) and the
//             Basic-Auth operator: everything, always — nobody can lock the
//             owner out of Admin → Access.
//   legacy    Enforcement off (default): the app's rules from before Access
//             existed (each area's `legacy` field), so nothing changes while
//             roles are being set up.
//   enforced  Enforcement on: only what the person's role grants. No role →
//             nothing. If access can't be read, nothing (fail closed).

export type AccessMode = "full" | "legacy" | "enforced";

export { ENFORCEMENT_READY };

export interface Access {
  mode: AccessMode;
  roleName: string | null;
  // Set while an access manager is previewing someone else (Admin → Access →
  // People → Preview): the app shows exactly that person's role.
  preview?: { email: string; roleName: string | null };
  level(key: string): Level;
  can(key: string, need?: Exclude<Level, "none">): boolean;
}

const emails = (v: string | undefined) =>
  (v || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export function accessOwnerEmails(): string[] {
  return emails(process.env.ACCESS_OWNER_EMAILS);
}

// No Supabase user is the Basic-Auth operator only in Basic mode. In Supabase
// mode it means the lookup failed (outage, token race) — never full access.
const basicMode = () => (process.env.AUTH_MODE || "basic").toLowerCase() !== "supabase";

export function isAccessOwner(user: AppUser | null): boolean {
  if (!user) return basicMode();
  const owners = accessOwnerEmails();
  if (owners.length) return owners.includes((user.email || "").trim().toLowerCase());
  return user.role === "admin";
}

function make(mode: AccessMode, roleName: string | null, level: (key: string) => Level): Access {
  return { mode, roleName, level, can: (key, need = "view") => atLeast(level(key), need) };
}

function legacyLevel(user: AppUser, area: Area | undefined): Level {
  if (!area) return "none";
  const top = area.levels.includes("edit") ? "edit" : "view";
  const ok =
    area.legacy === "all" ||
    (area.legacy === "admin" && user.role === "admin") ||
    (area.legacy === "accounting" && canAccessAccounting(user)) ||
    (area.legacy === "approver" && canAccessAccounting(user) && canApproveOwnerDraws(user));
  return ok ? top : "none";
}

export async function accessFor(user: AppUser | null): Promise<Access> {
  if (isAccessOwner(user)) return make("full", null, (key) => (CATALOG.some((a) => a.key === key) ? "edit" : "none"));
  if (!user) return make("enforced", null, () => "none");
  let enforce: boolean;
  try {
    // The stored switch only counts once the code says every section is wired.
    enforce = ENFORCEMENT_READY && (await getEnforcement());
  } catch (e) {
    console.error("[access] couldn't read enforcement; denying", e);
    return make("enforced", null, () => "none");
  }
  if (!enforce) {
    const byKey = new Map(CATALOG.map((a) => [a.key, a]));
    const level = (key: string): Level => {
      const area = byKey.get(key);
      const own = legacyLevel(user, area);
      return area?.parent ? (atLeast(level(area.parent), "view") ? own : "none") : own;
    };
    return make("legacy", null, level);
  }
  try {
    const held = user.email ? await getUserGrants(user.email) : null;
    if (!held) return make("enforced", null, () => "none");
    return make("enforced", held.roleName, (key) => levelFor(CATALOG, held.grants, key));
  } catch (e) {
    console.error("[access] couldn't read role; denying", e);
    return make("enforced", null, () => "none");
  }
}

// "Preview as": the cookie holds the email being previewed. Honoured only for
// people who can manage access, and it can only ever narrow what they see —
// the app shows the previewed person's role (as if enforcement were on).
export const PREVIEW_COOKIE = "pmc_access_preview";

async function previewEmail(): Promise<string | null> {
  try {
    const { cookies } = await import("next/headers");
    const v = (await cookies()).get(PREVIEW_COOKIE)?.value?.trim().toLowerCase();
    return v && v.includes("@") ? v : null;
  } catch {
    return null; // outside a request
  }
}

async function previewAccess(email: string): Promise<Access> {
  try {
    const held = await getUserGrants(email);
    const a = held
      ? make("enforced", held.roleName, (key) => levelFor(CATALOG, held.grants, key))
      : make("enforced", null, () => "none");
    return { ...a, preview: { email, roleName: held?.roleName ?? null } };
  } catch (e) {
    console.error("[access] preview failed; showing nothing", e);
    return { ...make("enforced", null, () => "none"), preview: { email, roleName: null } };
  }
}

// The signed-in person's own access, ignoring any preview (used to authorise
// starting / exiting a preview).
export async function realAccess(): Promise<Access> {
  return accessFor(await getCurrentUser());
}

export async function resolveAccess(): Promise<Access> {
  const real = await realAccess();
  const target = await previewEmail();
  if (!target || !real.can("admin.access", "edit")) return real;
  return previewAccess(target);
}

// Per request (React cache): the current user's access (or the preview).
export const getAccess = cache(resolveAccess);

// Pages: 404 unless allowed (same as a page that doesn't exist).
export async function requireAccess(key: string, need: Exclude<Level, "none"> = "view"): Promise<Access> {
  const access = await getAccess();
  if (!access.can(key, need)) notFound();
  return access;
}

export type Need = [key: string, level?: Exclude<Level, "none">];

// API routes: null when allowed, else a 403 to return. Pass every area the
// route needs, e.g. apiGuard(["dashboard"], ["data.tenantMoney"]).
export async function apiGuard(...needs: Need[]): Promise<NextResponse | null> {
  const access = await getAccess();
  for (const [key, level = "view"] of needs) {
    if (!access.can(key, level)) return NextResponse.json({ error: "You don't have access to this." }, { status: 403 });
  }
  return null;
}

// The person's sensitive-data flags (see ./data-view.ts).
export async function getDataView(): Promise<DataView> {
  return dataViewOf(await getAccess());
}
