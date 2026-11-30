import { getCurrentUser } from "@/lib/auth/supabase-server";
import { getAccess } from "@/lib/access/access";

// Gate for admin-only API routes: 401 when signed out, 403 without
// "Admin pages & settings" (Admin → Access).
export async function requireAdminUser() {
  const user = await getCurrentUser();
  if (!user) return { error: "Unauthorized", status: 401 as const };
  if (!(await getAccess()).can("admin", "edit")) return { error: "Admins only", status: 403 as const };
  return { user };
}
