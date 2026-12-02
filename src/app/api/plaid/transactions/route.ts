import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/config/features";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { ensurePlaidAnnotationColumns } from "@/lib/plaid-sync";
import { sanitizeAnnotationPatch } from "@/lib/transactions-view";
import { archivableSql } from "@/lib/archive-rules";
import { getQbExemptAccounts } from "@/lib/qb-exempt-db";
import { parseRowId } from "@/lib/transaction-splits";
import { setLinesReimbursable } from "@/lib/transaction-splits-db";
import { apiGuard, getAccess } from "@/lib/access/access";

// Bulk edit from the Transactions tab's multi-select: set the reimbursable flag
// on many transactions in one UPDATE. Same gating as the single-row PATCH
// (accounting feature + per-user accounting entitlement).
export const dynamic = "force-dynamic";

const MAX_IDS = 5000;

export async function PATCH(req: NextRequest) {
  const noAccess = await apiGuard(["accounting", "edit"]);
  if (noAccess) return noAccess;
  if (!isFeatureEnabled("accounting")) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  const user = await getCurrentUser();
  if (!(await getAccess()).can("accounting")) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);

  // "Archive all recorded": file away every posted transaction recorded in
  // QuickBooks AND either also in Rentvine or marked not reimbursable (the
  // not-reimbursable items are the ones that never go to Rentvine), in one
  // update (same eligibility as the single-row archive). Already-archived rows
  // are skipped so their original archived_at/by stamps are preserved. No id
  // list — it's a sweep.
  if (body && (body as { archiveAllRecorded?: unknown }).archiveAllRecorded === true) {
    try {
      await ensurePlaidAnnotationColumns(prisma);
      // RETURNING the ids so the page can offer Undo for exactly this batch.
      const rows = await prisma.$queryRaw<{ transaction_id: string }[]>(Prisma.sql`
        UPDATE plaid_transactions
        SET archived = true, archived_at = now(), archived_by = ${user?.email ?? "operator"}
        WHERE archived = false AND pending = false
          AND ${archivableSql(await getQbExemptAccounts())}
        RETURNING transaction_id`);
      const ids = rows.map((r) => r.transaction_id);
      return NextResponse.json({ ok: true, archived: ids.length, ids });
    } catch (e) {
      console.error(`[plaid] bulk archive-all-recorded failed:`, e);
      return NextResponse.json({ error: "Could not archive." }, { status: 500 });
    }
  }

  // Undo of a bulk archive: put back exactly the rows that batch archived.
  if (body && Array.isArray((body as { unarchiveIds?: unknown }).unarchiveIds)) {
    const raw = (body as { unarchiveIds: unknown[] }).unarchiveIds;
    const ids = [...new Set(raw.filter((x): x is string => typeof x === "string" && x !== ""))];
    if (ids.length === 0 || raw.length > MAX_IDS) {
      return NextResponse.json({ error: `Send between 1 and ${MAX_IDS} transactions.` }, { status: 400 });
    }
    try {
      await ensurePlaidAnnotationColumns(prisma);
      const unarchived = await prisma.$executeRaw(Prisma.sql`
        UPDATE plaid_transactions
        SET archived = false, archived_at = NULL, archived_by = NULL
        WHERE transaction_id = ANY(${ids}) AND archived = true`);
      return NextResponse.json({ ok: true, unarchived });
    } catch (e) {
      console.error(`[plaid] bulk unarchive failed for ${ids.length} rows:`, e);
      return NextResponse.json({ error: "Could not undo." }, { status: 500 });
    }
  }

  const rawIds: unknown = body?.ids;
  if (!Array.isArray(rawIds) || !body || !("reimbursable" in body)) {
    return NextResponse.json({ error: "Send ids and reimbursable." }, { status: 400 });
  }
  const rowIds = [...new Set(rawIds.filter((x): x is string => typeof x === "string" && x !== ""))];
  if (rowIds.length === 0 || rawIds.length > MAX_IDS) {
    return NextResponse.json({ error: `Select between 1 and ${MAX_IDS} transactions.` }, { status: 400 });
  }
  // A selected split line is "<charge>#<line>": it updates that line, not the charge.
  const ids: string[] = [];
  const lineIds: number[] = [];
  for (const id of rowIds) {
    const { lineId } = parseRowId(id);
    if (lineId !== null) lineIds.push(lineId);
    else ids.push(id);
  }
  const { reimbursable } = sanitizeAnnotationPatch({ reimbursable: body.reimbursable });

  try {
    await ensurePlaidAnnotationColumns(prisma);
    // Pending rows included: the sync carries their edits over when they post.
    const updated = ids.length
      ? await prisma.$executeRaw(Prisma.sql`
          UPDATE plaid_transactions
          SET reimbursable = ${reimbursable ?? null}, annotated_at = now(), annotated_by = ${user?.email ?? "operator"}
          WHERE transaction_id = ANY(${ids})`)
      : 0;
    const updatedLines = await setLinesReimbursable(lineIds, reimbursable ?? null);
    return NextResponse.json({ ok: true, updated: updated + updatedLines });
  } catch (e) {
    console.error(`[plaid] bulk reimbursable save failed for ${ids.length} rows:`, e);
    return NextResponse.json({ error: "Could not save." }, { status: 500 });
  }
}
