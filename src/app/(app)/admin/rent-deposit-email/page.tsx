import { requireAccess } from "@/lib/access/access";
import { listStaff } from "@/lib/staff";
import { getRentDepositRecipients } from "@/lib/rent-deposit-db";
import { RentDepositEmailEditor } from "./RentDepositEmailEditor";

// Admin → Rent deposit email: who is emailed when a Bank Transactions deposit
// is categorized Rent (see src/lib/rent-deposit.ts).
export const dynamic = "force-dynamic";

export default async function RentDepositEmailPage() {
  await requireAccess("admin", "edit");
  const [staff, recipients] = await Promise.all([listStaff(), getRentDepositRecipients().catch(() => [] as string[])]);
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Rent deposit email</h1>
        <p className="mt-1 text-sm text-slate-500">
          When a deposit on Accounting → Bank Transactions is categorized <strong>Rent</strong>, Reimb. is set to Yes.
          Once it also has a property, a note &ldquo;Rent was deposited for &lt;property&gt;&rdquo; is added to it and
          emailed to the people ticked here, once per deposit. <strong>Owner Contribution</strong> deposits get the
          same: &ldquo;Owner contribution was deposited for &lt;property&gt;&rdquo;, emailed to the same people.
        </p>
      </div>
      <RentDepositEmailEditor staff={staff} initial={recipients} />
    </div>
  );
}
