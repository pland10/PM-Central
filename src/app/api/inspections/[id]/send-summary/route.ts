import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth/supabase-server";
import { isFeatureEnabled } from "@/config/features";
import { getInspectionDetail, saveSummaryDraft } from "@/lib/inspections/db";
import { buildInspectionSummary } from "@/lib/inspections/summary";
import { sendEmail, isEmailConfigured, type EmailAttachment } from "@/lib/email";
import { apiGuard, getAccess } from "@/lib/access/access";
import { inspectionOwners, logSummarySend } from "@/lib/inspections/owner-email";

// Complete & send: email an inspection summary (with the sender-selected photos
// attached) to the inspections inbox, then stamp summary_sent_at. Needs
// RESEND_API_KEY; recipient is INSPECTION_SUMMARY_TO (default info@pmilighthouse.com).
//
// With `toOwners` (needs Admin → Access "Send inspection summaries to owners"):
// sent to those owners instead — only addresses on file as the property's
// owners in Rentvine — with the office copied and replies going to the sender.
// Every send is logged (inspection_summary_sends).
export const dynamic = "force-dynamic";
// Downloads selected photos + sends via Resend — headroom on serverless.
export const maxDuration = 60;

const DEFAULT_TO = "info@pmilighthouse.com";
const MAX_ATTACH_BYTES = 20 * 1024 * 1024; // keep the whole email well under Resend's cap

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const noAccess = await apiGuard(["inspections", "edit"]);
  if (noAccess) return noAccess;
  if (!isFeatureEnabled("inspections")) {
    return NextResponse.json({ error: "Inspections is disabled." }, { status: 404 });
  }
  if (!(await getCurrentUser())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isEmailConfigured()) {
    return NextResponse.json(
      { error: "Email isn't configured — set RESEND_API_KEY." },
      { status: 503 }
    );
  }

  const inspectionId = Number((await params).id);
  if (!Number.isFinite(inspectionId)) {
    return NextResponse.json({ error: "Bad id" }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    photoIds?: unknown;
    ownerMessage?: unknown;
    toOwners?: unknown;
  };
  const wantOwners = Array.isArray(body.toOwners)
    ? body.toOwners.filter((x): x is string => typeof x === "string").map((x) => x.trim().toLowerCase())
    : [];
  if (wantOwners.length && !(await getAccess()).can("actions.ownerInspectionEmail", "edit")) {
    return NextResponse.json({ error: "You don't have access to send summaries to owners." }, { status: 403 });
  }
  const selectedIds = Array.isArray(body.photoIds)
    ? body.photoIds.map((n) => Number(n)).filter(Number.isFinite)
    : [];
  const photoIds = new Set(selectedIds);
  const ownerMessage = typeof body.ownerMessage === "string" ? body.ownerMessage : "";

  const detail = await getInspectionDetail(inspectionId);
  if (!detail) return NextResponse.json({ error: "Inspection not found." }, { status: 404 });

  let owners: string[] = [];
  if (wantOwners.length) {
    const onFile = new Set((await inspectionOwners(detail.property?.id ?? detail.inspection.property_id)).map((o) => o.email));
    owners = [...new Set(wantOwners)].filter((e) => onFile.has(e));
    if (!owners.length) {
      return NextResponse.json({ error: "No owner email on file for this property in Rentvine." }, { status: 400 });
    }
  }

  // Fetch the selected photos and attach them (best-effort; skip any that fail
  // or that would push the email over the size cap).
  const attachments: EmailAttachment[] = [];
  let totalBytes = 0;
  for (const p of detail.photos) {
    if (!photoIds.has(p.id) || !p.url) continue;
    try {
      const res = await fetch(p.url);
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (totalBytes + buf.length > MAX_ATTACH_BYTES) continue;
      totalBytes += buf.length;
      attachments.push({
        filename: p.original_name || p.filename || `photo-${p.id}.jpg`,
        content: buf.toString("base64"),
        contentType: res.headers.get("content-type") || undefined,
      });
    } catch {
      // skip a photo we couldn't fetch
    }
  }

  const { subject, html } = buildInspectionSummary({
    inspection: detail.inspection,
    property: detail.property,
    checklist: detail.checklist,
    workItems: detail.workItems,
    attachedPhotoCount: attachments.length,
    ownerMessage,
  });

  const office = process.env.INSPECTION_SUMMARY_TO || DEFAULT_TO;
  const me = await getCurrentUser();
  const result = owners.length
    ? await sendEmail({ to: owners, cc: [office], replyTo: me?.email || undefined, subject, html, attachments })
    : await sendEmail({ to: office, subject, html, attachments });
  const to = owners.length ? owners : office;
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  const sentAt = new Date();
  try {
    await prisma.inspectVisit.update({
      where: { id: inspectionId },
      data: { summary_sent_at: sentAt },
    });
    // Remember what was sent (message + photo selection) so the dialog reopens
    // with the same draft next time.
    await saveSummaryDraft(inspectionId, ownerMessage, selectedIds);
  } catch {
    // email already went out; don't fail the request over the timestamp/draft
  }
  try {
    await logSummarySend(inspectionId, me?.email ?? null, owners.length ? owners : [office], owners.length ? "owner" : "office");
  } catch (e) {
    console.error("[inspections] couldn't log the summary send:", e instanceof Error ? e.message : e);
  }

  return NextResponse.json({
    ok: true,
    to,
    attached: attachments.length,
    sentAt: sentAt.toISOString(),
  });
}
