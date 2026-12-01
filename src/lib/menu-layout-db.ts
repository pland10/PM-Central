import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { MenuLayout } from "@/lib/menu-layout";

// The saved sidebar arrangement (Admin → Menu), one row in app_settings under
// key 'menu_layout'. Table created on first use.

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

// The raw saved layout, or null (nothing saved / table not reachable → default).
export async function getSavedMenu(): Promise<unknown | null> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<Array<{ value: unknown }>>(
      Prisma.sql`SELECT value FROM app_settings WHERE key = 'menu_layout'`
    );
    return rows[0]?.value ?? null;
  } catch (e) {
    console.error("[menu] couldn't read the saved menu; using the default", e);
    return null;
  }
}

// Save a layout, or null to go back to the default.
export async function saveMenu(layout: MenuLayout | null, actor: string): Promise<void> {
  await ensureTable();
  if (layout === null) {
    await prisma.$executeRaw(Prisma.sql`DELETE FROM app_settings WHERE key = 'menu_layout'`);
    return;
  }
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO app_settings (key, value, updated_at, updated_by)
               VALUES ('menu_layout', ${JSON.stringify(layout)}::jsonb, now(), ${actor})
               ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`
  );
}
