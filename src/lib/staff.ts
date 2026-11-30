import { getInspectionsDb } from "@/lib/inspections/supabase";
import type { StaffMember } from "@/lib/work-order-notes";
import { accountingAllowedEmails } from "@/lib/accounting-access";
import { isAccountingStaff } from "@/lib/transaction-notes";
import { getEnforcement, listRoles, listUserRoles } from "@/lib/access/access-db";
import { CATALOG, ENFORCEMENT_READY } from "@/lib/access/catalog";
import { levelFor } from "@/lib/access/policy";
import { accessOwnerEmails } from "@/lib/access/access";

// Everyone who logs into PM-Central (the Supabase Auth users), as name + email.
// The only people a work-order note can be emailed to. Empty if Supabase isn't
// configured (e.g. basic-auth dev).
export async function listStaff(): Promise<StaffMember[]> {
  const db = getInspectionsDb();
  if (!db) return [];
  const res = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (res.error) return [];
  return (res.data?.users ?? [])
    .filter((u) => u.email)
    .map((u) => {
      const m = (u.user_metadata ?? {}) as Record<string, unknown>;
      const name = (typeof m.full_name === "string" && m.full_name) || (typeof m.name === "string" && m.name) || u.email!;
      return { name, email: u.email! };
    })
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
}

// The people with Accounting access (ACCOUNTING_ALLOWED_EMAILS, or admins when
// it's unset — see isAccountingStaff): the only ones a transaction note can be
// emailed to, since it carries card details.
//
// Once Admin → Access enforcement is on: owners plus everyone whose role grants
// Accounting.
export async function listAccountingStaff(): Promise<StaffMember[]> {
  const db = getInspectionsDb();
  if (!db) return [];
  const res = await db.auth.admin.listUsers({ page: 1, perPage: 1000 });
  if (res.error) return [];
  if (ENFORCEMENT_READY && (await getEnforcement().catch(() => true))) {
    const [roles, userRoles] = await Promise.all([listRoles(), listUserRoles()]);
    const owners = new Set(accessOwnerEmails());
    const isAdmin = (app: Record<string, unknown>) => app.role === "admin" || app.can_delete === true || app.can_edit_all === true;
    const ok = new Set(
      (res.data?.users ?? [])
        .filter((u) => {
          const e = (u.email ?? "").toLowerCase();
          if (!e) return false;
          // Owners (ACCESS_OWNER_EMAILS, or admins until it's set) see everything.
          if (owners.size ? owners.has(e) : isAdmin((u.app_metadata ?? {}) as Record<string, unknown>)) return true;
          const role = roles.find((r) => r.id === userRoles.get(e));
          return !!role && levelFor(CATALOG, role.grants, "accounting") !== "none";
        })
        .map((u) => u.email!.toLowerCase())
    );
    return (await listStaff()).filter((s) => ok.has(s.email.toLowerCase()));
  }
  const allowed = accountingAllowedEmails();
  const users = (res.data?.users ?? []).filter(
    (u) => u.email && isAccountingStaff((u.app_metadata ?? {}) as Record<string, unknown>, u.email, allowed)
  );
  const emails = new Set(users.map((u) => u.email!.toLowerCase()));
  return (await listStaff()).filter((s) => emails.has(s.email.toLowerCase()));
}
