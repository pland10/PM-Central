import { NextRequest, NextResponse } from "next/server";
import { Webhook } from "standardwebhooks";
import { handleInboundEmail, type ReceivedEmailEvent } from "@/lib/note-reply-inbound";

// Resend webhook for received emails (reply-by-email to note emails; see
// src/lib/note-reply-inbound.ts). No login: it proves itself with Resend's
// signature (RESEND_WEBHOOK_SECRET, whsec_…, from the webhook's page in
// Resend). Public via the /api/webhooks/ middleware exemption.
export const dynamic = "force-dynamic";
// Downloading and storing a reply's attachments can take a while.
export const maxDuration = 60;

const header = (req: NextRequest, name: string) =>
  req.headers.get(`svix-${name}`) ?? req.headers.get(`webhook-${name}`) ?? "";

export async function POST(req: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Not configured." }, { status: 503 });

  const payload = await req.text();
  let event: { type?: string; data?: ReceivedEmailEvent };
  try {
    event = new Webhook(secret).verify(payload, {
      "webhook-id": header(req, "id"),
      "webhook-timestamp": header(req, "timestamp"),
      "webhook-signature": header(req, "signature"),
    }) as typeof event;
  } catch {
    return NextResponse.json({ error: "Bad signature." }, { status: 401 });
  }

  if (event.type !== "email.received" || !event.data?.email_id) return NextResponse.json({ ok: true, ignored: event.type });
  const { status, outcome } = await handleInboundEmail(event.data);
  return NextResponse.json({ ok: status < 400, outcome }, { status });
}
