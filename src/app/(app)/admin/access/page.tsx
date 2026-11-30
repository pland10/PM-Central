import { requireAccess } from "@/lib/access/access";
import { loadAccessData } from "@/lib/access/admin-data";
import { AccessManager } from "./AccessManager";

// Admin → Access: who can see and change what. See src/lib/access/.
export const dynamic = "force-dynamic";

export default async function AccessPage() {
  await requireAccess("admin.access", "edit");
  const data = await loadAccessData();
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Access</h1>
        <p className="mt-1 text-sm text-slate-500">
          Roles decide which sections people can open and which sensitive data (tenant info, owner info, money) they can see
          anywhere in the app. Give each person one role.
        </p>
      </div>
      <AccessManager initial={data} />
    </div>
  );
}
