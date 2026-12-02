import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEFAULT_QB_EXEMPT_ACCOUNTS, cleanAccountList } from "@/lib/qb-exempt";

// The QuickBooks-exempt (trust) account list, stored in app_settings under
// 'qb_exempt_accounts' (the table Admin → Menu uses; created on first use).
// Nothing saved → DEFAULT_QB_EXEMPT_ACCOUNTS. See ./qb-exempt.ts.

const DDL = `CREATE TABLE IF NOT EXISTS app_settings (
  key        TEXT PRIMARY KEY,
  value      JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by TEXT
)`;

let table: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!table) {
    table = (async () => {
      await prisma.$executeRawUnsafe(DDL);
    })().catch((e) => {
      table = null;
      throw e;
    });
  }
  return table;
}

export async function getQbExemptAccounts(): Promise<string[]> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Array<{ value: unknown }>>(
      Prisma.sql`SELECT value FROM app_settings WHERE key = 'qb_exempt_accounts'`
    );
    return rows.length ? cleanAccountList(rows[0].value) : DEFAULT_QB_EXEMPT_ACCOUNTS;
  } catch (e) {
    console.error("[qb-exempt] couldn't read the list; using the default", e);
    return DEFAULT_QB_EXEMPT_ACCOUNTS;
  }
}

export async function saveQbExemptAccounts(list: unknown, actor: string): Promise<string[]> {
  await ensureTable();
  const clean = cleanAccountList(list);
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO app_settings (key, value, updated_at, updated_by)
               VALUES ('qb_exempt_accounts', ${JSON.stringify(clean)}::jsonb, now(), ${actor})
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`
  );
  return clean;
}

// SQL: this plaid_transactions row is in an exempt account.
export function qbExemptSql(list: string[]): Prisma.Sql {
  if (!list.length) return Prisma.sql`false`;
  const lowered = list.map((a) => a.trim().toLowerCase());
  return Prisma.sql`(lower(btrim(coalesce(account_name, ''))) = ANY(${lowered}))`;
}

// Every account name seen on Bank Transactions, for picking trust accounts.
export async function listBankAccountNames(): Promise<string[]> {
  try {
    const rows = await prisma.$queryRaw<Array<{ name: string }>>(
      Prisma.sql`SELECT DISTINCT btrim(account_name) AS name FROM plaid_transactions
                 WHERE coalesce(btrim(account_name), '') <> '' ORDER BY 1`
    );
    return rows.map((r) => r.name);
  } catch {
    return []; // table not created yet
  }
}
