import { describe, expect, it } from "vitest";
import { htmlToPlain, sanitizeNoteHtml } from "@/lib/rich-text";

describe("sanitizeNoteHtml (rich-text notes)", () => {
  it("keeps the formatting the editor makes", () => {
    const html = '<p><strong>Bold</strong> <em>it</em> <u>u</u> <s>s</s></p><ul><li>one</li></ul><ol><li>two</li></ol>';
    expect(sanitizeNoteHtml(html)).toBe(html);
  });

  it("keeps http(s)/mailto links, opening safely in a new tab", () => {
    expect(sanitizeNoteHtml('<p><a href="https://rentvine.com/x">RV</a></p>')).toBe(
      '<p><a href="https://rentvine.com/x" target="_blank" rel="noopener noreferrer">RV</a></p>'
    );
    expect(sanitizeNoteHtml('<a href="mailto:a@b.com">a</a>')).toContain('href="mailto:a@b.com"');
  });

  it("strips scripts, event handlers and javascript: / data: links", () => {
    const out = sanitizeNoteHtml(
      '<p onclick="x()">hi<script>alert(1)</script></p><a href="javascript:alert(1)">bad</a><img src="data:image/png;base64,xx"><iframe src="https://x"></iframe>'
    );
    expect(out).not.toMatch(/script|onclick|javascript:|data:|iframe/i);
    expect(out).toContain("hi");
  });

  it("keeps https images, drops anything else", () => {
    expect(sanitizeNoteHtml('<img src="https://abc.supabase.co/storage/v1/object/public/x.jpg" alt="leak">')).toBe(
      '<img src="https://abc.supabase.co/storage/v1/object/public/x.jpg" alt="leak" />'
    );
    expect(sanitizeNoteHtml('<img src="http://insecure/x.jpg">')).toBe("");
  });

  it("drops style and class attributes", () => {
    expect(sanitizeNoteHtml('<p style="color:red" class="x">t</p>')).toBe("<p>t</p>");
  });
});

describe("htmlToPlain", () => {
  it("turns a rich note into readable text for previews", () => {
    expect(htmlToPlain('<p>Leak <strong>found</strong></p><ul><li>call owner</li></ul><p><a href="https://x">link</a></p><img src="https://x/a.jpg">')).toBe(
      "Leak found\n• call owner\nlink\n[picture]"
    );
  });
});
