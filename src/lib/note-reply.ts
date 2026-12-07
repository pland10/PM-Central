import { randomBytes } from "node:crypto";

// Reply by email (pure helpers). A note email's Reply-To is a per-thread
// address reply+<token>@<NOTE_REPLY_DOMAIN>; Resend receives the reply and
// calls /api/webhooks/resend-inbound, which adds it to the thread
// (src/lib/note-reply-inbound.ts). Storage: ./note-reply-db.ts.

export const TOKEN_LEN = 24;

export function newReplyToken(): string {
  // 24 chars of [a-z0-9] from 24 random bytes (~124 bits).
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  return Array.from(randomBytes(TOKEN_LEN), (b) => alphabet[b % alphabet.length]).join("");
}

export const replyAddress = (token: string, domain: string) => `reply+${token}@${domain}`;

// "Paul <Paul@X.com>" → "paul@x.com"
export function emailAddress(raw: string): string {
  const m = /<([^>]+)>/.exec(raw ?? "");
  return (m ? m[1] : raw ?? "").trim().toLowerCase();
}

// The thread token from the addresses a reply was sent to (null if none is ours).
export function replyToken(addresses: string[], domain: string): string | null {
  const d = domain.toLowerCase().replace(/[.]/g, "\\.");
  const re = new RegExp(`^reply\\+([a-z0-9]{${TOKEN_LEN}})@${d}$`);
  for (const a of addresses ?? []) {
    const m = re.exec(emailAddress(a));
    if (m) return m[1];
  }
  return null;
}

// The new part of a reply: everything above the quoted earlier email, minus
// the signature. Handles Gmail ("On … wrote:"), Outlook (separator line,
// From:/Sent: block, "Original Message") and "> " quoting.
export function extractReply(text: string): string {
  const lines = (text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    const next = `${t} ${(lines[i + 1] ?? "").trim()}`;
    if (/^On\b.*\bwrote:$/i.test(t) || (/^On\b/i.test(t) && /\bwrote:$/i.test(next))) break;
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(t)) break;
    if (/^_{8,}$/.test(t)) break;
    if (/^From:\s/i.test(t) && lines.slice(i + 1, i + 4).some((l) => /^(Sent|Date):\s/i.test(l.trim()))) break;
    if (/^>/.test(t)) break;
    if (/^--\s*$/.test(line)) break;
    if (/^Sent from my \w+/i.test(t) || /^Get Outlook for /i.test(t)) continue;
    out.push(line.replace(/\s+$/, ""));
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const escapeHtml = (s: string) => esc(s).replace(/"/g, "&quot;");

// The reply as rich-note HTML (paragraphs per line; sanitized again on save).
export const replyToHtml = (text: string) => text.split("\n").map((l) => `<p>${esc(l)}</p>`).join("");

// Is the From address really the sender? Only a check tied to the From
// domain counts: DMARC pass for header.from=<domain>, or DKIM pass signed by
// that domain (header.d / header.i). SPF alone (envelope sender) or DKIM from
// another domain doesn't. No Authentication-Results header = not verified.
export function senderVerified(headers: Record<string, string> | null | undefined, fromEmail: string): boolean {
  const domain = fromEmail.split("@")[1]?.toLowerCase();
  if (!domain) return false;
  const results = Object.entries(headers ?? {})
    .filter(([k]) => k.toLowerCase() === "authentication-results")
    .map(([, val]) => String(val).toLowerCase())
    .join(";");
  const d = domain.replace(/[.]/g, "\\.");
  return results
    .split(";")
    .map((part) => part.trim())
    .some(
      (r) =>
        new RegExp(`^dmarc=pass\\b.*\\bheader\\.from=${d}(\\s|$)`).test(r) ||
        new RegExp(`^dkim=pass\\b.*\\bheader\\.(d=|i=@?)${d}(\\s|$)`).test(r)
    );
}
