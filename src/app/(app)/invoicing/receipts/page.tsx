import { requireFeature } from "@/config/features";
import { loadReceipts } from "@/lib/receipts-db";
import { InvoicingTabs } from "../InvoicingTabs";
import { SetupNeeded } from "../customers/SetupNeeded";
import { ReceiptsList } from "./ReceiptsList";
import { requireAccess, getAccess } from "@/lib/access/access";

// Inspector receipts: proof a Squatter Watch inspector was paid for the visits
// listed (money out — separate from invoices).
export const dynamic = "force-dynamic";

export default async function ReceiptsPage() {
  await requireAccess("invoicing");
  requireFeature("invoicing");
  const [receipts, access] = await Promise.all([loadReceipts(), getAccess()]);
  return (
    <div>
      <InvoicingTabs />
      {receipts ? <ReceiptsList receipts={receipts} isAdmin={access.can("actions.delete", "edit")} /> : <SetupNeeded />}
    </div>
  );
}
