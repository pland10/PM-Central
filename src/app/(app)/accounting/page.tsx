import { notFound } from "next/navigation";
import { requireFeature } from "@/config/features";
import { isPlaidConfigured } from "@/lib/plaid";
import { fetchPlaidTransactions } from "@/lib/plaid-db";
import { getQbExemptAccounts } from "@/lib/qb-exempt-db";
import { listHideRulesSafe } from "@/lib/transaction-filters-db";
import { listCategoryNamesSafe, listNeverReimbursableSafe } from "@/lib/transaction-categories-db";
import { buildPropertyChoices, listPropertyOptions, type PropertyOption } from "@/lib/property-options";
import { listActiveUnits } from "@/lib/rentvine-units";
import { prisma } from "@/lib/prisma";
import { patternToLike } from "@/lib/transaction-filters";
import { attachBillCandidates, rentvineBillUrl } from "@/lib/rv-bill-db";
import { transactionNoteSummaries } from "@/lib/transaction-notes-db";
import { loadCategoryHistory } from "@/lib/category-suggest-db";
import { loadAiCategories } from "@/lib/ai-category-db";
import { AccountingTabs } from "./AccountingTabs";
import { ConnectButton } from "./transactions/ConnectButton";
import { HdImportButton } from "./transactions/HdImportButton";
import { TransactionsTable } from "./transactions/TransactionsTable";
import { requireAccess, getAccess } from "@/lib/access/access";

// Accounting → Bank Transactions tab (the default): card/bank transactions
// (Amex, Home Depot, …) pulled from Plaid by the daily sync
// (scripts/sync-plaid.ts) into plaid_transactions. The table itself (summary
// bar, sort/filter, inline-editable annotation columns) is the client component
// TransactionsTable; this server component just loads the rows. The Rentvine
// Transactions tab lives at /accounting/rentvine.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AccountingPage() {
  await requireAccess("accounting");
  requireFeature("accounting");
  if (!(await getAccess()).can("accounting")) notFound();
  const configured = isPlaidConfigured();
  // Admin hide filters (Admin → Transaction filters), e.g. *CSG FORTE*.
  const hideLikes = configured ? (await listHideRulesSafe()).map((r) => patternToLike(r.pattern)) : [];
  const [{ rows, accounts, linkedCount, capped, hiddenCount }, categories, properties, units] = configured
    ? await Promise.all([
        fetchPlaidTransactions(2000, hideLikes),
        listCategoryNamesSafe(),
        listPropertyOptions().catch((): PropertyOption[] => []),
        listActiveUnits(prisma),
      ])
    : [{ rows: [], accounts: [], linkedCount: 0, capped: false, hiddenCount: 0 }, [], [], []];
  // Properties, plus each unit of a multi-unit property, for the picker.
  const propertyChoices = buildPropertyChoices(properties, units);
  // "Billed in Rentvine?" — each charge's same-amount Rentvine bill lines
  // (rv_bill_charges); the table checks them against the tagged property.
  const rowsWithBills = rows.length ? await attachBillCandidates(rows) : rows;
  // Notes thread per transaction (count + latest) for the Notes column.
  const noteSummaries = rows.length ? await transactionNoteSummaries() : {};
  // Category counts per merchant over the older transactions not loaded here,
  // for the "Suggested:" guess under each empty Category box.
  const categoryHistory = rows.length
    ? await loadCategoryHistory(prisma, [...new Set(rows.map((r) => r.transactionId))])
    : [];
  // Claude's cached guesses for uncategorized rows ("AI suggests:"); the table
  // asks for the rest. Off until ANTHROPIC_API_KEY is set.
  const aiEnabled = !!process.env.ANTHROPIC_API_KEY;
  const aiSuggestions = aiEnabled
    ? await loadAiCategories(
        prisma,
        rows.filter((r) => !r.split && !r.categoryOverride.trim()).map((r) => r.transactionId)
      )
    : {};

  return (
    <div>
      <h1 className="text-lg font-semibold text-ink">Accounting</h1>
      <AccountingTabs />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          Card &amp; bank transactions from your connected accounts, refreshed daily. Mark each one
          reimbursable, set your own category, and tick it off as it&apos;s recorded.
        </p>
        <div className="flex items-start gap-2">
          <HdImportButton />
          <ConnectButton disabled={!configured} />
        </div>
      </div>

      {!configured ? (
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Plaid isn&apos;t configured for this environment yet. Set <code>PLAID_CLIENT_ID</code>,{" "}
          <code>PLAID_SECRET</code>, and <code>PLAID_ENV</code> on the service to enable connecting
          accounts.
        </p>
      ) : rows.length === 0 && hiddenCount === 0 ? (
        <div className="mt-4 rounded-lg border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm text-slate-600">
            {linkedCount > 0
              ? "No transactions yet — the next daily sync will pull them in."
              : "No accounts connected yet."}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Use “Connect account” to link a card or bank through Plaid.
          </p>
        </div>
      ) : (
        <div className="mt-4">
          <TransactionsTable
            initialRows={rowsWithBills}
            accounts={accounts}
            qbExemptAccounts={await getQbExemptAccounts()}
            neverReimbursableCategories={await listNeverReimbursableSafe()}
            capped={capped}
            hiddenCount={hiddenCount}
            canManageFilters={(await getAccess()).can("admin", "edit")}
            categories={categories}
            properties={propertyChoices}
            rentvineBillUrl={rentvineBillUrl()}
            noteSummaries={noteSummaries}
            categoryHistory={categoryHistory}
            aiEnabled={aiEnabled}
            aiSuggestions={aiSuggestions}
          />
        </div>
      )}
    </div>
  );
}
