import { requireAccess } from "@/lib/access/access";
import { isFeatureEnabled } from "@/config/features";
import { NAV_ITEMS } from "@/components/nav-items";
import { reconcileMenu } from "@/lib/menu-layout";
import { getSavedMenu } from "@/lib/menu-layout-db";
import { MenuEditor } from "./MenuEditor";

// Admin → Menu: arrange the sidebar (order, groups, group names, hidden items).
export const dynamic = "force-dynamic";

export default async function MenuAdminPage() {
  await requireAccess("admin", "edit");
  const layout = reconcileMenu(await getSavedMenu(), NAV_ITEMS.map((n) => n.feature));
  const items = NAV_ITEMS.map((n) => ({ key: n.feature, label: n.label, enabled: isFeatureEnabled(n.feature) }));
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Menu</h1>
        <p className="mt-1 text-sm text-slate-500">
          Arrange the sidebar for everyone: order, groups and group names, and what&apos;s left out. Each person still only
          sees the items their role allows (Admin → Access).
        </p>
      </div>
      <MenuEditor initial={layout} items={items} />
    </div>
  );
}
