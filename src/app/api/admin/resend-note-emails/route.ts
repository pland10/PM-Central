import { NextRequest, NextResponse } from "next/server";
import { apiGuard, getAccess } from "@/lib/access/access";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { noteReplyDomain } from "@/lib/note-reply-send";
import { isRecipient, listEmailedNotes, resendNoteTo, type EmailedNote } from "@/lib/note-resend";
import { etDateOf, etToUtcIso } from "@/lib/wo-visits";

// Admin → Resend note emails (see src/lib/note-resend.ts).
//   GET  ?date=YYYY-MM-DD (New York day; default today) → the note emails that
//        went to me that day, in sections I can see, + whether reply-by-email is on
//   POST { date, items: [{ kind, id }] } → send those again, to me only, with a
//        reply-by-email address
export const dynamic = "force-dynamic";

const AREA: Record<EmailedNote["kind"], string> = { wo: "maintenance", txn: "accounting", draw: "accounting" };
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const nextDay = (d: string) => new Date(Date.parse(`${d}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

async function mine(date: string, me: string): Promise<EmailedNote[]> {
  const access = await getAccess();
  const all = await listEmailedNotes(etToUtcIso(date, "00:00"), etToUtcIso(nextDay(date), "00:00"));
  return all.filter((n) => isRecipient(n.emailedTo, me) && access.can(AREA[n.kind], "view"));
}

const label = (n: EmailedNote) =>
  n.kind === "wo" ? `WO #${n.ref.woNumber || "—"}` : n.kind === "txn" ? "Bank transaction" : `Owner draws · ${n.ref.month ?? ""}`;

export async function GET(req: NextRequest) {
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const me = (await getCurrentUser())?.email?.toLowerCase();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams.get("date");
  const date = isDate(q) ? q : etDateOf(new Date().toISOString());
  const notes = (await mine(date, me)).map((n) => ({
    kind: n.kind,
    id: n.id,
    label: label(n),
    author: n.authorName || n.authorEmail,
    emailedAt: n.emailedAt,
    snippet: n.body.replace(/\s+/g, " ").trim().slice(0, 140),
  }));
  return NextResponse.json({ date, notes, replyOn: !!noteReplyDomain() });
}

export async function POST(req: NextRequest) {
  const noAccess = await apiGuard(["admin", "edit"]);
  if (noAccess) return noAccess;
  const me = (await getCurrentUser())?.email?.toLowerCase();
  if (!me) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const b = await req.json().catch(() => null);
  if (!isDate(b?.date) || !Array.isArray(b?.items)) return NextResponse.json({ error: "Bad request." }, { status: 400 });

  const available = await mine(b.date, me);
  const failed: { kind: string; id: number; error: string }[] = [];
  let sent = 0;
  for (const it of b.items.slice(0, 200)) {
    const n = available.find((x) => x.kind === it?.kind && x.id === Number(it?.id));
    if (!n) {
      failed.push({ kind: String(it?.kind), id: Number(it?.id), error: "Not found." });
      continue;
    }
    const r = await resendNoteTo(n, me, req.nextUrl.origin);
    if (r.ok) sent++;
    else {
      failed.push({ kind: n.kind, id: n.id, error: r.error });
      if (/reply-by-email/i.test(r.error)) break; // nothing else will go either
    }
  }
  return NextResponse.json({ sent, failed });
}
