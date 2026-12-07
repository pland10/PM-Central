import { getEnforcement, listRoles, listUserRoles } from "@/lib/access/access-db";
import { CATALOG, ENFORCEMENT_READY } from "@/lib/access/catalog";
import { levelFor } from "@/lib/access/policy";
import { accessOwnerEmails } from "@/lib/access/access";
import { getInspectionsDb } from "@/lib/inspections/supabase";

// Everyone (by lower-cased email) who may see `key` once Admin → Access
// enforcement is on: owners (ACCESS_OWNER_EMAILS, or admins until it's set)
// plus people whose role grants it (at least `level`). Returns null while enforcement is off —
// callers then keep their old rule. Used for who gets emails / alerts that
// carry sensitive data.
export async function emailsWithAccess(key: string, level: "view" | "edit" = "view"): Promise<Set<string> | null> {
  if (!ENFORCEMENT_READY) return null;
  const on = await getEnforcement().catch(() => true); // can't tell → treat as on (fail closed)
  if (!on) return null;
  const db = getInspectionsDb();
  if (!db) return new Set();
  const res = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (res.error) return new Set();
  const [roles, userRoles] = await Promise.all([listRoles(), listUserRoles()]);
  const owners = new Set(accessOwnerEmails());
  const isAdmin = (app: Record<string, unknown>) => app.role === "admin" || app.can_delete === true || app.can_edit_all === true;
  const out = new Set<string>();
  for (const u of res.data?.users ?? []) {
    const e = (u.email ?? "").toLowerCase();
    if (!e) continue;
    const owner = owners.size ? owners.has(e) : isAdmin((u.app_metadata ?? {}) as Record<string, unknown>);
    const role = roles.find((r) => r.id === userRoles.get(e));
    const has = role ? levelFor(CATALOG, role.grants, key) : "none";
    if (owner || (level === "edit" ? has === "edit" : has !== "none")) out.add(e);
  }
  return out;
}
