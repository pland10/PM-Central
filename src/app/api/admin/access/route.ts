import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { accessFor, ENFORCEMENT_READY } from "@/lib/access/access";
import { STARTER_ROLES } from "@/lib/access/catalog";
import { deleteRole, listRoles, listUserRoles, saveRole, setEnforcement, setUserRole } from "@/lib/access/access-db";
import { loadAccessData } from "@/lib/access/admin-data";

// Admin → Access: roles, who holds them, the audit log and the enforcement
// switch. Only people who can manage access (owners, or a role granting
// "admin.access") get anything — everyone else sees a 404.
export const dynamic = "force-dynamic";

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function gate(): Promise<{ deny: NextResponse } | { actor: string; owner: boolean }> {
  const user = await getCurrentUser();
  const access = await accessFor(user);
  if (!access.can("admin.access", "edit")) return { deny: bad("Not found.", 404) };
  return { actor: user?.email || "basic-auth", owner: access.mode === "full" };
}

// Only owners may hand out "Manage access" (or change who has it), so someone
// who manages access can't make themselves an owner in all but name.
const OWNERS_ONLY = "Only an owner can change roles that include “Manage access”, or turn enforcement on or off.";
const managesAccess = (grants: unknown) =>
  !!grants && typeof grants === "object" && (grants as Record<string, unknown>)["admin.access"] === "edit";

const ID = /^[a-z0-9-]{1,40}$/;

// Same-site JSON only: blocks cross-site form posts (Basic-Auth credentials are
// resent by the browser; Supabase cookies are SameSite=Lax).
function crossSite(req: NextRequest): NextResponse | null {
  if (!(req.headers.get("content-type") || "").toLowerCase().startsWith("application/json")) return bad("Send JSON.", 415);
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return bad("Cross-site request refused.", 403);
  return null;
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
  const blocked = crossSite(req);
  if (blocked) return blocked;
  const g = await gate();
  if ("deny" in g) return g.deny;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const roles = await listRoles();
  const roleById = (id: unknown) => roles.find((r) => r.id === id);

  switch (body.action) {
    case "saveRole": {
      const r = (body.role ?? {}) as Record<string, unknown>;
      const name = typeof r.name === "string" ? r.name.trim() : "";
      if (!name || name.length > 60) return bad("Give the role a name (up to 60 characters).");
      const description = typeof r.description === "string" ? r.description.trim().slice(0, 200) : "";
      let id: string;
      if (r.id === undefined || r.id === null || r.id === "") {
        // New role: id from the name, and it must not already exist.
        id = slug(name);
        if (!ID.test(id)) return bad("Give the role a name with letters or numbers.");
        if (roleById(id)) return bad(`There's already a role called “${roleById(id)!.name}”.`, 409);
      } else {
        if (typeof r.id !== "string" || !ID.test(r.id)) return bad("Bad role id.");
        id = r.id;
        if (!roleById(id)) return bad("That role doesn't exist any more — reload.", 404);
      }
      if (!g.owner && (managesAccess(r.grants) || managesAccess(roleById(id)?.grants))) return bad(OWNERS_ONLY, 403);
      await saveRole({ id, name, description, grants: (r.grants ?? {}) as Record<string, never> }, g.actor);
      return NextResponse.json({ ok: true, id });
    }
    case "deleteRole": {
      if (typeof body.id !== "string") return bad("Missing role.");
      if (!g.owner && managesAccess(roleById(body.id)?.grants)) return bad(OWNERS_ONLY, 403);
      try {
        await deleteRole(body.id, g.actor);
      } catch (e) {
        return bad(e instanceof Error ? e.message : "Couldn't delete the role.", 409);
      }
      return NextResponse.json({ ok: true });
    }
    case "setUserRole": {
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      if (!email.includes("@")) return bad("Missing email.");
      const roleId = typeof body.roleId === "string" && body.roleId ? body.roleId : null;
      if (roleId && !roleById(roleId)) return bad("That role doesn't exist any more — reload.", 404);
      if (!g.owner) {
        const current = (await listUserRoles()).get(email);
        if (managesAccess(roleById(roleId)?.grants) || managesAccess(roleById(current)?.grants)) return bad(OWNERS_ONLY, 403);
      }
      await setUserRole(email, roleId, g.actor);
      return NextResponse.json({ ok: true });
    }
    case "seed": {
      const have = new Set(roles.map((r) => r.id));
      for (const r of STARTER_ROLES) {
        if (have.has(r.id)) continue;
        if (!g.owner && managesAccess(r.grants)) continue; // the Admin starter role is for owners to add
        await saveRole(r, g.actor);
      }
      return NextResponse.json({ ok: true });
    }
    case "enforce": {
      if (!g.owner) return bad(OWNERS_ONLY, 403);
      const on = body.on === true;
      if (on && !ENFORCEMENT_READY) return bad("Enforcement isn't available yet — sections are still being wired up.", 409);
      await setEnforcement(on, g.actor);
      return NextResponse.json({ ok: true });
    }
    default:
      return bad("Unknown action.");
  }
}
