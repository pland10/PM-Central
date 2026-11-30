import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AREA_KEYS } from "@/lib/access/catalog";
import type { Grants, Level } from "@/lib/access/policy";

// Storage for access control (Admin → Access). App-owned tables, created on
// first use (prisma/sql/access.sql is the same DDL):
//   access_roles       a role and its grants ({ areaKey: "view" | "edit" | "none" })
//   access_user_roles  which role each login (by email) holds — one per person
//   access_settings    "enforce" = on/off (off: the app's old rules apply)
//   access_audit       who changed what, when

const DDL = [
  `CREATE TABLE IF NOT EXISTS access_roles (
     id          TEXT PRIMARY KEY,
     name        TEXT NOT NULL,
     description TEXT NOT NULL DEFAULT '',
     grants      JSONB NOT NULL DEFAULT '{}'::jsonb,
     updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by  TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS access_user_roles (
     email      TEXT PRIMARY KEY,
     role_id    TEXT NOT NULL REFERENCES access_roles(id),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS access_settings (
     key        TEXT PRIMARY KEY,
     value      TEXT NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by TEXT
   )`,
  `CREATE TABLE IF NOT EXISTS access_audit (
     id     BIGSERIAL PRIMARY KEY,
     at     TIMESTAMPTZ NOT NULL DEFAULT now(),
     actor  TEXT,
     action TEXT NOT NULL,
     target TEXT NOT NULL DEFAULT '',
     detail JSONB
   )`,
  `CREATE INDEX IF NOT EXISTS access_audit_at ON access_audit (at DESC)`,
];

let tables: Promise<void> | null = null;
export function ensureAccessTables(): Promise<void> {
  if (!tables) {
    tables = (async () => {
      for (const sql of DDL) await prisma.$executeRawUnsafe(sql);
    })().catch((e) => {
      tables = null;
      throw e;
    });
  }
  return tables;
}

export interface AccessRole {
  id: string;
  name: string;
  description: string;
  grants: Grants;
  users: number;
}

const LEVELS = new Set<Level>(["none", "view", "edit"]);

export function cleanGrants(raw: unknown): Grants {
  const out: Grants = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (AREA_KEYS.has(k) && LEVELS.has(v as Level)) out[k] = v as Level;
  }
  return out;
}

async function audit(actor: string, action: string, target: string, detail?: unknown) {
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO access_audit (actor, action, target, detail) VALUES (${actor}, ${action}, ${target}, ${
      detail === undefined ? null : JSON.stringify(detail)
    }::jsonb)`
  );
}

export async function listRoles(): Promise<AccessRole[]> {
  await ensureAccessTables();
  const rows = await prisma.$queryRaw<Array<{ id: string; name: string; description: string; grants: unknown; users: number }>>(
    Prisma.sql`SELECT r.id, r.name, r.description, r.grants,
                      (SELECT COUNT(*)::int FROM access_user_roles u WHERE u.role_id = r.id) AS users
                 FROM access_roles r ORDER BY r.name`
  );
  return rows.map((r) => ({ id: r.id, name: r.name, description: r.description, grants: cleanGrants(r.grants), users: Number(r.users) }));
}

export async function saveRole(
  role: { id: string; name: string; description: string; grants: Grants },
  actor: string
): Promise<void> {
  await ensureAccessTables();
  const grants = cleanGrants(role.grants);
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO access_roles (id, name, description, grants, updated_at, updated_by)
               VALUES (${role.id}, ${role.name}, ${role.description}, ${JSON.stringify(grants)}::jsonb, now(), ${actor})
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description,
                 grants = EXCLUDED.grants, updated_at = now(), updated_by = EXCLUDED.updated_by`
  );
  await audit(actor, "role.save", role.id, { name: role.name, grants });
}

export async function deleteRole(id: string, actor: string): Promise<void> {
  await ensureAccessTables();
  const [{ n }] = await prisma.$queryRaw<Array<{ n: number }>>(
    Prisma.sql`SELECT COUNT(*)::int AS n FROM access_user_roles WHERE role_id = ${id}`
  );
  if (Number(n) > 0) throw new Error(`${n} people still have this role — move them to another role first.`);
  await prisma.$executeRaw(Prisma.sql`DELETE FROM access_roles WHERE id = ${id}`);
  await audit(actor, "role.delete", id);
}

export async function listUserRoles(): Promise<Map<string, string>> {
  await ensureAccessTables();
  const rows = await prisma.$queryRaw<Array<{ email: string; role_id: string }>>(
    Prisma.sql`SELECT email, role_id FROM access_user_roles`
  );
  return new Map(rows.map((r) => [r.email, r.role_id]));
}

export async function setUserRole(email: string, roleId: string | null, actor: string): Promise<void> {
  await ensureAccessTables();
  const e = email.trim().toLowerCase();
  if (roleId) {
    await prisma.$executeRaw(
      Prisma.sql`INSERT INTO access_user_roles (email, role_id, updated_at, updated_by) VALUES (${e}, ${roleId}, now(), ${actor})
                 ON CONFLICT (email) DO UPDATE SET role_id = EXCLUDED.role_id, updated_at = now(), updated_by = EXCLUDED.updated_by`
    );
  } else {
    await prisma.$executeRaw(Prisma.sql`DELETE FROM access_user_roles WHERE email = ${e}`);
  }
  await audit(actor, "user.role", e, { role: roleId });
}

export async function getUserGrants(email: string): Promise<{ roleId: string; roleName: string; grants: Grants } | null> {
  await ensureAccessTables();
  const rows = await prisma.$queryRaw<Array<{ role_id: string; name: string; grants: unknown }>>(
    Prisma.sql`SELECT u.role_id, r.name, r.grants FROM access_user_roles u JOIN access_roles r ON r.id = u.role_id
                WHERE u.email = ${email.trim().toLowerCase()}`
  );
  if (!rows.length) return null;
  return { roleId: rows[0].role_id, roleName: rows[0].name, grants: cleanGrants(rows[0].grants) };
}

export async function getEnforcement(): Promise<boolean> {
  await ensureAccessTables();
  const rows = await prisma.$queryRaw<Array<{ value: string }>>(
    Prisma.sql`SELECT value FROM access_settings WHERE key = 'enforce'`
  );
  return rows[0]?.value === "on";
}

export async function setEnforcement(on: boolean, actor: string): Promise<void> {
  await ensureAccessTables();
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO access_settings (key, value, updated_at, updated_by) VALUES ('enforce', ${on ? "on" : "off"}, now(), ${actor})
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`
  );
  await audit(actor, "enforce", on ? "on" : "off");
}

export interface AuditEntry {
  at: string;
  actor: string | null;
  action: string;
  target: string;
  detail: unknown;
}

export async function listAudit(limit = 200): Promise<AuditEntry[]> {
  await ensureAccessTables();
  const rows = await prisma.$queryRaw<Array<{ at: Date; actor: string | null; action: string; target: string; detail: unknown }>>(
    Prisma.sql`SELECT at, actor, action, target, detail FROM access_audit ORDER BY at DESC LIMIT ${limit}`
  );
  return rows.map((r) => ({ ...r, at: new Date(r.at).toISOString() }));
}
