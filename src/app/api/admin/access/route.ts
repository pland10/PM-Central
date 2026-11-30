import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { accessFor, ENFORCEMENT_READY } from "@/lib/access/access";
import { STARTER_ROLES } from "@/lib/access/catalog";
import { deleteRole, listRoles, saveRole, setEnforcement, setUserRole } from "@/lib/access/access-db";
import { loadAccessData } from "@/lib/access/admin-data";

// Admin → Access: roles, who holds them, the audit log and the enforcement
// switch. Only people who can manage access (owners, or a role granting
// "admin.access") get anything — everyone else sees a 404.
export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function gate(): Promise<{ deny: NextResponse } | { actor: string }> {
  const user = await getCurrentUser();
  const access = await accessFor(user);
  if (!access.can("admin.access", "edit")) return { deny: bad("Not found.", 404) };
  return { actor: user?.email || "basic-auth" };
}

export async function GET(): Promise<NextResponse> {
  const g = await gate();
  if ("deny" in g) return g.deny;
  return NextResponse.json(await loadAccessData());
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40);

export async function POST(req: NextRequest): Promise<NextResponse> {
  const g = await gate();
  if ("deny" in g) return g.deny;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  switch (body.action) {
    case "saveRole": {
      const r = (body.role ?? {}) as Record<string, unknown>;
      const name = typeof r.name === "string" ? r.name.trim() : "";
      if (!name || name.length > 60) return bad("Give the role a name (up to 60 characters).");
      const id = (typeof r.id === "string" && r.id) || slug(name);
      if (!id) return bad("Give the role a name with letters or numbers.");
      const description = typeof r.description === "string" ? r.description.trim().slice(0, 200) : "";
      await saveRole({ id, name, description, grants: (r.grants ?? {}) as Record<string, never> }, g.actor);
      return NextResponse.json({ ok: true, id });
    }
    case "deleteRole": {
      if (typeof body.id !== "string") return bad("Missing role.");
      try {
        await deleteRole(body.id, g.actor);
      } catch (e) {
        return bad(e instanceof Error ? e.message : "Couldn't delete the role.", 409);
      }
      return NextResponse.json({ ok: true });
    }
    case "setUserRole": {
      const email = typeof body.email === "string" ? body.email.trim() : "";
      if (!email.includes("@")) return bad("Missing email.");
      const roleId = typeof body.roleId === "string" && body.roleId ? body.roleId : null;
      await setUserRole(email, roleId, g.actor);
      return NextResponse.json({ ok: true });
    }
    case "seed": {
      const have = new Set((await listRoles()).map((r) => r.id));
      for (const r of STARTER_ROLES) if (!have.has(r.id)) await saveRole(r, g.actor);
      return NextResponse.json({ ok: true });
    }
    case "enforce": {
      const on = body.on === true;
      if (on && !ENFORCEMENT_READY) return bad("Enforcement isn't available yet — sections are still being wired up.", 409);
      await setEnforcement(on, g.actor);
      return NextResponse.json({ ok: true });
    }
    default:
      return bad("Unknown action.");
  }
}
