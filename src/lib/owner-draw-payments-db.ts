import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { groupDrawPayments, type DrawPayment, type PaymentDbRow } from "@/lib/owner-draw-payments";

// Payments received per owner (portfolio) for an Owner Draws month: everything
// posted that month, plus — on the current month — anything posted earlier
// that is still pending (money on its way). From the `payments` table that
// settlement_sync.py fills (prisma/sql/payments.sql). Empty if that table isn't
// there or can't be read, so the page still loads.
export async function loadDrawPayments(
  month: string, // YYYY-MM
  opts: { includeOlderPending: boolean; tenantNames: boolean }
): Promise<Record<string, DrawPayment[]>> {
  if (!/^\d{4}-\d{2}$/.test(month)) return {};
  const first = `${month}-01`;
  try {
    const rows = await prisma.$queryRaw<PaymentDbRow[]>(Prisma.sql`
      SELECT source_id, portfolio_id::text AS portfolio_id, status, amount::float8 AS amount, tenant, property_address,
             -- Read through to_jsonb so this works before the sync adds the columns (null until then).
             to_jsonb(payments) ->> 'property_id' AS property_id,
             to_jsonb(payments) ->> 'property_name' AS property_name,
             to_char(date_posted, 'YYYY-MM-DD') AS date_posted,
             to_char(clear_date, 'YYYY-MM-DD') AS clear_date,
             to_char(expected_clear, 'YYYY-MM-DD') AS expected_clear,
             to_char(return_date, 'YYYY-MM-DD') AS return_date
      FROM payments
      WHERE portfolio_id IS NOT NULL AND status <> 'voided'
        AND (
          (date_posted >= ${first}::date AND date_posted < (${first}::date + interval '1 month'))
          OR (${opts.includeOlderPending} AND status = 'pending' AND date_posted < ${first}::date)
        )
      ORDER BY date_posted, source_id
      LIMIT 5000`);
    return groupDrawPayments(rows, { tenantNames: opts.tenantNames });
  } catch (e) {
    console.error("[owner-draws] payments load failed:", e instanceof Error ? e.message : e);
    return {};
  }
}
