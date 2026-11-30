import { ENFORCEMENT_READY, isAccessOwner } from "@/lib/access/access";
import { getEnforcement, listAudit, listRoles, listUserRoles } from "@/lib/access/access-db";
import { CATALOG } from "@/lib/access/catalog";
import { getInspectionsDb } from "@/lib/inspections/supabase";

// Everything Admin → Access shows: the catalog, roles, every login with their
// role, the audit log and the enforcement switch. Shared by the page and its API.

export interface AccessUser {
  email: string;
  name: string;
  lastSignIn: string | null;
  roleId: string | null;
  owner: boolean;
}

export async function listLogins(roles: Map<string, string>): Promise<AccessUser[]> {
  const db = getInspectionsDb();
  if (!db) return [];
  const res = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  return (res.data?.users ?? [])
    .filter((u) => u.email)
    .map((u) => {
      const email = u.email!.toLowerCase();
      const m = (u.user_metadata ?? {}) as Record<string, unknown>;
      const name = (typeof m.full_name === "string" && m.full_name) || (typeof m.name === "string" && m.name) || email;
      const app = (u.app_metadata ?? {}) as Record<string, unknown>;
      const role = app.role === "admin" || app.can_delete === true || app.can_edit_all === true ? "admin" : "user";
      return {
        email,
        name,
        lastSignIn: (u.last_sign_in_at as string | undefined) ?? null,
        roleId: roles.get(email) ?? null,
        owner: isAccessOwner({ id: u.id, email, name, role, canDelete: false, canEditAll: false, dashboardOrder: null, dashboardHidden: null }),
      };
    })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

export async function loadAccessData() {
  const [roles, userRoles, audit, enforce] = await Promise.all([listRoles(), listUserRoles(), listAudit(), getEnforcement()]);
  return {
    catalog: CATALOG,
    roles,
    users: await listLogins(userRoles),
    audit,
    enforce,
    enforcementReady: ENFORCEMENT_READY,
  };
}
