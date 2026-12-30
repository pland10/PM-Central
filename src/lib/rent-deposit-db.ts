import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ensurePlaidAnnotationColumns } from "@/lib/plaid-sync";
import { RENT_CATEGORY, depositNoticeKind, type DepositKind } from "@/lib/rent-deposit";

// Storage for the Rent deposit notice (see ./rent-deposit.ts):
//   - who gets the email: app_settings 'rent_deposit_recipients' (a list of
//     emails; the table Admin → Menu uses, created on first use);
//   - when a transaction's notice went out: plaid_transactions.rent_notice_at,
//     so it's sent once per transaction.

const DDL = [
  `CREATE TABLE IF NOT EXISTS app_settings (
     key        TEXT PRIMARY KEY,
     value      JSONB NOT NULL,
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_by TEXT
   )`,
  `ALTER TABLE plaid_transactions ADD COLUMN IF NOT EXISTS rent_notice_at TIMESTAMPTZ`,
];

let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await ensurePlaidAnnotationColumns(prisma);
      for (const sql of DDL) await prisma.$executeRawUnsafe(sql);
    })().catch((e) => {
      ready = null;
      throw e;
    });
  }
  return ready;
}

export async function getRentDepositRecipients(): Promise<string[]> {
  await ensure();
  const rows = await prisma.$queryRaw<{ value: unknown }[]>(
    Prisma.sql`SELECT value FROM app_settings WHERE key = 'rent_deposit_recipients'`
  );
  const v = rows[0]?.value;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export async function saveRentDepositRecipients(list: string[], actor: string): Promise<string[]> {
  await ensure();
  await prisma.$executeRaw(Prisma.sql`
    INSERT INTO app_settings (key, value, updated_at, updated_by)
    VALUES ('rent_deposit_recipients', ${JSON.stringify(list)}::jsonb, now(), ${actor})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`);
  return list;
}

// Claim this transaction's one deposit notice: the first time it's categorized
// Rent or Owner Contribution AND has a property (atomic, so two quick saves
// can't both send). Returns which kind, or null. One notice per transaction,
// whichever category triggered it. Not for split charges, whose lines carry
// the categories.
export async function claimRentNotice(transactionId: string): Promise<DepositKind | null> {
  await ensure();
  const rows = await prisma.$queryRaw<{ category: string | null }[]>(Prisma.sql`
    UPDATE plaid_transactions SET rent_notice_at = now()
    WHERE transaction_id = ${transactionId}
      AND rent_notice_at IS NULL
      AND lower(btrim(coalesce(category_override, ''))) IN (${RENT_CATEGORY}, 'owner contribution', 'owner contributions', 'squatter watch management fee')
      AND coalesce(property_external_id, '') <> ''
      AND NOT EXISTS (SELECT 1 FROM transaction_splits s WHERE s.transaction_id = plaid_transactions.transaction_id)
    RETURNING category_override AS category`);
  return rows.length ? depositNoticeKind(rows[0].category) : null;
}
