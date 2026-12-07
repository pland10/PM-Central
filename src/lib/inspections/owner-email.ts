import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Sending an inspection summary to the property's owners
// (Admin → Access: "Send inspection summaries to owners").
//
// Owners come from Rentvine: inspection property (rv_id) → the synced
// Rentvine property → its portfolio's owner contacts with an email. The
// route only ever sends to addresses in this list.

export type OwnerRecipient = { name: string; email: string };

const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export async function inspectionOwners(inspectPropertyId: number | null | undefined): Promise<OwnerRecipient[]> {
  if (inspectPropertyId == null) return [];
  const ip = await prisma.inspectProperty.findUnique({ where: { id: inspectPropertyId }, select: { rv_id: true } });
  if (!ip?.rv_id) return [];
  const prop = await prisma.property.findFirst({
    where: { source: "rentvine", externalId: ip.rv_id },
    select: {
      portfolio: {
        select: { owners: { select: { contact: { select: { firstName: true, lastName: true, companyName: true, email: true } } } } },
      },
    },
  });
  const out: OwnerRecipient[] = [];
  const seen = new Set<string>();
  for (const o of prop?.portfolio?.owners ?? []) {
    const email = (o.contact.email ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email) || seen.has(email)) continue;
    seen.add(email);
    const name = [o.contact.firstName, o.contact.lastName].filter(Boolean).join(" ").trim() || o.contact.companyName || email;
    out.push({ name, email });
  }
  return out;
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
