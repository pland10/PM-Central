import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchReport, reportsConfigured } from "@/lib/rentvine-reports";

// Sending an inspection summary to the property's owners
// (Admin → Access: "Send inspection summaries to owners").
//
// Owners come live from Rentvine: inspection property (rv_id, the bare
// Rentvine property id or "unit-<unitId>") → the property's portfolio →
// GET /portfolios/{id}?includes=owners, whose owner contacts carry the email.
// (The synced owner contacts in PM Central have no emails.) The route only
// ever sends to addresses in this list.

export type OwnerRecipient = { name: string; email: string };

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function rentvineBase(): string {
  const explicit = (process.env.RENTVINE_BASE_URL || "").trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const sub = process.env.RENTVINE_SUBDOMAIN || process.env.RENTVINE_ACCOUNT || "pmilighthouse";
  return `https://${sub}.rentvine.com/api/manager`;
}

const bareId = (externalId: string | null | undefined): string | null => {
  const id = String(externalId ?? "").split(":").pop()?.trim() ?? "";
  return /^\d+$/.test(id) ? id : null;
};

// The Rentvine property id behind an inspection property's rv_id.
async function rentvinePropertyId(rvId: string): Promise<string | null> {
  const unit = /^unit-(\d+)$/.exec(rvId);
  if (!unit) return bareId(rvId);
  const rows = await prisma.$queryRaw<Array<{ property_external_id: string | null }>>(
    Prisma.sql`SELECT property_external_id FROM rentvine_units WHERE unit_id::text = ${unit[1]} LIMIT 1`,
  );
  return bareId(rows[0]?.property_external_id);
}

async function rvGet(path: string): Promise<Record<string, unknown> | null> {
  const res = await fetchReport(`${rentvineBase()}${path}`);
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

async function portfolioId(propertyId: string): Promise<string | null> {
  const prop = await prisma.property.findFirst({
    where: { source: "rentvine", OR: [{ externalId: propertyId }, { externalId: { endsWith: `:property:${propertyId}` } }] },
    select: { portfolio: { select: { externalId: true } } },
  });
  const synced = bareId(prop?.portfolio?.externalId);
  if (synced) return synced;
  const live = await rvGet(`/properties/${propertyId}`);
  const p = (live?.property ?? live) as { portfolioID?: unknown } | undefined;
  return bareId(p?.portfolioID == null ? null : String(p.portfolioID));
}

type RvContact = { name?: string | null; firstName?: string | null; lastName?: string | null; companyName?: string | null; email?: string | null };

export async function inspectionOwners(inspectPropertyId: number | null | undefined): Promise<OwnerRecipient[]> {
  if (inspectPropertyId == null || !reportsConfigured()) return [];
  try {
    const ip = await prisma.inspectProperty.findUnique({ where: { id: inspectPropertyId }, select: { rv_id: true } });
    if (!ip?.rv_id) return [];
    const propertyId = await rentvinePropertyId(ip.rv_id);
    const pid = propertyId ? await portfolioId(propertyId) : null;
    if (!pid) return [];
    const data = await rvGet(`/portfolios/${pid}?includes=owners`);
    const owners = (Array.isArray(data?.owners) ? data.owners : []) as Array<{ contact?: RvContact | null }>;
    const out: OwnerRecipient[] = [];
    const seen = new Set<string>();
    for (const o of owners) {
      const c = o.contact ?? {};
      const email = (c.email ?? "").trim().toLowerCase();
      if (!EMAIL_RE.test(email) || seen.has(email)) continue;
      seen.add(email);
      const name = [c.firstName, c.lastName].filter(Boolean).join(" ").trim() || c.name?.trim() || c.companyName?.trim() || email;
      out.push({ name, email });
    }
    return out;
  } catch (e) {
    console.error("[inspection owners] lookup failed:", e instanceof Error ? e.message : e);
    return [];
  }
}

// Every summary sent (to the office or to owners): who sent it, to whom, when.
// App-owned, created on first use (prisma/sql/inspection_summary_sends.sql).
let ready: Promise<void> | null = null;
function ensure(): Promise<void> {
  ready ??= prisma
    .$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS inspection_summary_sends (
         id            SERIAL PRIMARY KEY,
         inspection_id INTEGER NOT NULL,
         kind          TEXT NOT NULL,
         sent_by       TEXT,
         recipients    TEXT[] NOT NULL DEFAULT '{}',
         sent_at       TIMESTAMPTZ NOT NULL DEFAULT now()
       )`,
    )
    .then(() => prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS inspection_summary_sends_insp_idx ON inspection_summary_sends (inspection_id, sent_at DESC)`))
    .then(() => undefined)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

export async function logSummarySend(inspectionId: number, sentBy: string | null, recipients: string[], kind: "office" | "owner"): Promise<void> {
  await ensure();
  await prisma.$executeRaw(
    Prisma.sql`INSERT INTO inspection_summary_sends (inspection_id, kind, sent_by, recipients) VALUES (${inspectionId}, ${kind}, ${sentBy}, ${recipients})`,
  );
}

export type SummarySend = { kind: "office" | "owner"; sentBy: string | null; recipients: string[]; sentAt: string };

export async function listSummarySends(inspectionId: number): Promise<SummarySend[]> {
  await ensure();
  const rows = await prisma.$queryRaw<Array<{ kind: string; sent_by: string | null; recipients: string[]; sent_at: Date }>>(
    Prisma.sql`SELECT kind, sent_by, recipients, sent_at FROM inspection_summary_sends WHERE inspection_id = ${inspectionId} ORDER BY sent_at DESC LIMIT 20`,
  );
  return rows.map((r) => ({
    kind: r.kind === "owner" ? "owner" : "office",
    sentBy: r.sent_by,
    recipients: r.recipients ?? [],
    sentAt: new Date(r.sent_at).toISOString(),
  }));
}
