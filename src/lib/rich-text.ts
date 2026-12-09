import sanitizeHtml from "sanitize-html";

// Rich-text notes (Maintenance). The editor (src/components/RichNoteEditor.tsx)
// produces HTML; it is cleaned HERE, on the server, before it's saved, shown or
// emailed — never trust the browser's HTML. Allowed: paragraphs, bold/italic/
// underline/strike, lists, quotes, http(s)/mailto links (new tab, noopener),
// and https images (uploaded to storage). Everything else is dropped.

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "blockquote", "a", "img", "h3", "h4", "span"],
  allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt"], span: ["class"] },
  // A @mention keeps only its "mention" class (for the highlight); the editor's
  // other classes and the data-* (which carry the person's email) are dropped.
  allowedClasses: { span: ["mention"] },
  allowedSchemes: ["https", "http", "mailto"],
  allowedSchemesByTag: { img: ["https"] },
  allowProtocolRelative: false,
  disallowedTagsMode: "discard",
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { href: attribs.href ?? "", target: "_blank", rel: "noopener noreferrer" },
    }),
  },
  exclusiveFilter: (frame) => frame.tag === "img" && !frame.attribs.src,
};

export const NOTE_HTML_MAX = 50_000;

export function sanitizeNoteHtml(html: string): string {
  return sanitizeHtml(String(html ?? "").slice(0, NOTE_HTML_MAX), OPTIONS).trim();
}

// Plain-text version for list previews, search and the email's text part.
export function htmlToPlain(html: string): string {
  const marked = (html ?? "")
    .replace(/<img\b[^>]*>/gi, "[picture]")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/(p|li|h3|h4|blockquote|div|tr)>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n");
  const text = sanitizeHtml(marked, { allowedTags: [], allowedAttributes: {} });
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

// The note from a POST/PATCH body: rich text (`bodyHtml`, cleaned here) wins
// over plain `body`. `body` is always the plain-text copy (list previews,
// search); `html` is null for a plain note. `normalize` trims/caps the plain text.
export function readNoteBody(
  b: { body?: unknown; bodyHtml?: unknown } | null,
  normalize: (input: unknown) => string | null
): { body: string | null; html: string | null } {
  if (typeof b?.bodyHtml === "string") {
    const html = sanitizeNoteHtml(b.bodyHtml);
    const body = normalize(htmlToPlain(html));
    return body ? { body, html } : { body: null, html: null };
  }
  return { body: normalize(b?.body), html: null };
}

const escText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A note's body for an email: the sanitized HTML with pictures kept inside the
// message width, or the plain text with line breaks.
export function noteEmailBody(body: string, html?: string | null): string {
  if (!html) return escText(body).replace(/\n/g, "<br>");
  return html
    .replace(/<img /g, '<img style="max-width:100%;height:auto;border-radius:4px" ')
    .replace(/<p><\/p>/g, "<br>")
    .replace(/<p>/g, '<p style="margin:0 0 6px">');
}
