import { notFound } from "next/navigation";
import { requireFeature } from "@/config/features";

import { fetchManagementDraws, isRentvineConfigured } from "@/lib/accounting";
import { prisma } from "@/lib/prisma";
import { fetchBatchedMap, listBatchesWithItems, mergeBatched } from "@/lib/payout-batches";
import { AccountingTabs } from "../AccountingTabs";
import { ManagementDraws } from "../ManagementDraws";
import { requireAccess, getAccess } from "@/lib/access/access";

// Accounting → Rentvine Transactions tab: the management-company trust draws
// (PMI Lighthouse + Reimbursable) read live from Rentvine, with the batching
// workflow for moving money from trust → operating. The Bank Transactions tab
// (Plaid) is the default and lives at /accounting.
export const dynamic = "force-dynamic";
// Live Rentvine report fetches — headroom for serverless (Vercel); no-op on Railway.
export const maxDuration = 60;

export default async function RentvineTransactionsPage() {
  await requireAccess("accounting");
  requireFeature("accounting");
  if (!(await getAccess()).can("accounting")) notFound();
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="text-lg font-semibold text-ink">Accounting</h1>
      <AccountingTabs />
      <RentvineTransactions />
    </div>
  );
}

async function RentvineTransactions() {
  if (!isRentvineConfigured()) {
    return (
      <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
        Rentvine isn&apos;t configured for this environment. Set <code>RENTVINE_API_KEY</code> and{" "}
        <code>RENTVINE_API_SECRET</code> (and <code>RENTVINE_BASE_URL</code>) on the service to load
        live payments.
      </p>
    );
  }

  // Rentvine web subdomain, for the per-row "Open in Rentvine" deep links
  // (same resolution the work-order create route uses).
  const rentvineAccount = (process.env.RENTVINE_SUBDOMAIN || process.env.RENTVINE_ACCOUNT || "pmilighthouse").trim();

  // The batches are our own data — load them regardless so they always show,
  // even when the live Rentvine draw list is busy/timing out. Kick that off in
  // parallel with the live fetch.
  const batchesP = listBatchesWithItems(prisma);
  const draws = await fetchManagementDraws();

  if (!draws.ok) {
    // Live payments didn't load — still render the local batches, with a
    // non-fatal notice instead of a blank screen.
    const batches = await batchesP;
    const liveError = draws.status === 429 ? "Rentvine is busy right now (too many requests)." : draws.error;
    return (
      <ManagementDraws initialRows={[]} batches={batches} asOf="" rentvineAccount={rentvineAccount} liveError={liveError} />
    );
  }

  const [batched, batches] = await Promise.all([
    fetchBatchedMap(prisma, draws.rows.map((r) => r.payoutId)),
    batchesP,
  ]);
  const rows = mergeBatched(draws.rows, batched);

  return (
    <ManagementDraws initialRows={rows} batches={batches} asOf={draws.asOf} rentvineAccount={rentvineAccount} />
  );
}
