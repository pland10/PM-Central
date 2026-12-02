import sanitizeHtml from "sanitize-html";

// Rich-text notes (Maintenance). The editor (src/components/RichNoteEditor.tsx)
// produces HTML; it is cleaned HERE, on the server, before it's saved, shown or
// emailed — never trust the browser's HTML. Allowed: paragraphs, bold/italic/
// underline/strike, lists, quotes, http(s)/mailto links (new tab, noopener),
// and https images (uploaded to storage). Everything else is dropped.

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "strong", "b", "em", "i", "u", "s", "ul", "ol", "li", "blockquote", "a", "img", "h3", "h4"],
  allowedAttributes: { a: ["href", "target", "rel"], img: ["src", "alt"] },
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
    .replace(/<\/(p|li|h3|h4|blockquote)>/gi, "\n")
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
