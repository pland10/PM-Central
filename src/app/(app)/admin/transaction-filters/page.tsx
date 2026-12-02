import Link from "next/link";
import { notFound } from "next/navigation";
import { listHideRulesSafe } from "@/lib/transaction-filters-db";
import { TransactionFiltersManager } from "./TransactionFiltersManager";
import { QbExemptManager } from "./QbExemptManager";
import { getQbExemptAccounts, listBankAccountNames } from "@/lib/qb-exempt-db";
import { requireAccess, getAccess } from "@/lib/access/access";

// Admin → Transaction filters: patterns (e.g. *CSG FORTE*) whose matching
// card/bank transactions are hidden from Accounting → Bank Transactions.
export const dynamic = "force-dynamic";

export default async function TransactionFiltersPage() {
  await requireAccess("admin");
  if (!(await getAccess()).can("admin", "edit")) notFound();
  const [rules, qbExempt, bankAccounts] = await Promise.all([
    listHideRulesSafe(),
    getQbExemptAccounts(),
    listBankAccountNames(),
  ]);

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight">Transaction filters</h1>
        <p className="mt-1 text-sm text-slate-500">
          Transactions whose description or merchant match a filter are hidden from{" "}
          <Link href="/accounting" className="font-medium text-brand-600 hover:underline">
            Accounting → Bank Transactions
          </Link>{" "}
          and left out of its totals. Use <code>*</code> as a wildcard (e.g. <code>*CSG FORTE*</code>);
          text without <code>*</code> matches anywhere. Not case-sensitive. Removing a filter brings
          its transactions back.
        </p>
      </div>
      <TransactionFiltersManager initialRules={rules} />
      <QbExemptManager initial={qbExempt} knownAccounts={bankAccounts} />
    </div>
  );
}
