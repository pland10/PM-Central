"use client";

import { useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Link from "@tiptap/extension-link";
import Image from "@tiptap/extension-image";
import Placeholder from "@tiptap/extension-placeholder";
import { shrinkForUpload } from "@/lib/photo-shrink-client";
import { TakePhotoButton } from "@/components/TakePhotoButton";
import { mentionExtension, mentionEmails } from "@/components/note-mention";
import type { StaffMember } from "@/lib/work-order-notes";

// Rich-text box for notes (Maintenance): bold / italic / underline, lists,
// links, pictures and PDFs (pick a file, paste or drag one in — uploaded to
// /api/work-orders/notes/images, which returns a link). Pictures show in the
// note; a PDF is added as a "📄 name.pdf" link. onChange gets the HTML
// and a plain-text copy; the server sanitizes the HTML (src/lib/rich-text.ts)
// before it's saved, so this is never trusted. Default export so NotesPanel
// can lazy-load it (Tiptap is only downloaded when a notes panel opens).

const DEFAULT_UPLOAD_URL = "/api/work-orders/notes/images";

export function normalizeLink(raw: string): string {
  const s = raw.trim();
  if (!s) return "";
  if (/^(https?:|mailto:)/i.test(s)) return s;
  if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(s)) return `mailto:${s}`;
  return `https://${s.replace(/^\/+/, "")}`;
}

const isPdf = (f: File) => f.type === "application/pdf" || (!f.type && /\.pdf$/i.test(f.name));
const isAttachable = (f: File) => f.type.startsWith("image/") || isPdf(f);

async function uploadFile(file: File, uploadUrl: string): Promise<{ url: string; kind: "image" | "file"; name: string }> {
  const fd = new FormData();
  fd.append("image", isPdf(file) ? file : await shrinkForUpload(file));
  const res = await fetch(uploadUrl, { method: "POST", body: fd });
  const d = (await res.json().catch(() => ({}))) as { url?: string; kind?: string; name?: string; error?: string };
  if (!res.ok || !d.url) throw new Error(d.error || `Upload failed (${res.status})`);
  return { url: d.url, kind: d.kind === "file" ? "file" : "image", name: d.name || file.name };
}

export default function RichNoteEditor({
  ariaLabel,
  initialHtml,
  placeholder,
  onChange,
  onBusyChange,
  uploadUrl = DEFAULT_UPLOAD_URL,
  mentionStaff,
  onMentionsChange,
  onSubmit,
}: {
  ariaLabel: string;
  initialHtml?: string;
  placeholder?: string;
  onChange: (html: string, text: string) => void;
  onBusyChange?: (busy: boolean) => void; // true while a picture uploads
  uploadUrl?: string; // where pictures go (each section checks its own access)
  // Staff who can be @mentioned; when given, typing "@" opens a typeahead and
  // onMentionsChange reports the emails mentioned (for the notes email).
  mentionStaff?: StaffMember[];
  onMentionsChange?: (emails: string[]) => void;
  // Ctrl+Enter (Cmd+Enter on a Mac) saves; without it, that key adds a line break.
  onSubmit?: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const editorRef = useRef<Editor | null>(null);
  // Keep the live staff list reachable from the (once-built) mention suggestion.
  const staffRef = useRef<StaffMember[]>(mentionStaff ?? []);
  staffRef.current = mentionStaff ?? [];
  const submitRef = useRef(onSubmit);
  submitRef.current = onSubmit;

  async function insertPictures(files: File[], at?: number) {
    const pics = files.filter(isAttachable);
    if (!pics.length) return false;
    setError(null);
    setUploading((n) => {
      if (n === 0) onBusyChange?.(true);
      return n + pics.length;
    });
    for (const f of pics) {
      try {
        const up = await uploadFile(f, uploadUrl);
        const ed = editorRef.current;
        if (!ed) continue;
        // Never replace what's selected: a selected picture (a note that starts
        // with one opens with it selected) gets the new one added after it.
        const sel = ed.state.selection;
        const pos = at ?? (sel.empty ? sel.from : sel.to);
        const node =
          up.kind === "file"
            ? {
                type: "paragraph",
                content: [
                  {
                    type: "text",
                    text: `📄 ${up.name}`,
                    marks: [{ type: "link", attrs: { href: up.url, target: "_blank", rel: "noopener noreferrer" } }],
                  },
                ],
              }
            : { type: "image", attrs: { src: up.url, alt: f.name } };
        ed.chain().focus().insertContentAt(pos, node).run();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't upload the file.");
      } finally {
        setUploading((n) => {
          if (n === 1) onBusyChange?.(false);
          return n - 1;
        });
      }
    }
    return true;
  }

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({ heading: false, code: false, codeBlock: false, horizontalRule: false }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true, defaultProtocol: "https", HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" } }),
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
      ...(mentionStaff ? [mentionExtension(staffRef)] : []),
    ],
    content: initialHtml || "",
    editorProps: {
      attributes: {
        "aria-label": ariaLabel,
        role: "textbox",
        "aria-multiline": "true",
        class: "rich-note min-h-[5rem] max-h-[50vh] overflow-y-auto px-2.5 py-1.5 font-sans text-sm focus:outline-none",
      },
      handleKeyDown: (_view, event) => {
        if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || !submitRef.current) return false;
        event.preventDefault();
        submitRef.current();
        return true;
      },
      handlePaste: (_view, event) => {
        const files = Array.from(event.clipboardData?.files ?? []);
        if (!files.some(isAttachable)) return false;
        event.preventDefault();
        void insertPictures(files);
        return true;
      },
      handleDrop: (view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []);
        if (!files.some(isAttachable)) return false;
        event.preventDefault();
        const pos = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos;
        void insertPictures(files, pos);
        return true;
      },
    },
    onCreate: ({ editor }) => {
      editorRef.current = editor;
    },
    onUpdate: ({ editor }) => {
      onChange(editor.isEmpty ? "" : editor.getHTML(), editor.getText({ blockSeparator: "\n" }).trim());
      onMentionsChange?.(mentionEmails(editor));
    },
  });
  editorRef.current = editor;

  function setLink() {
    if (!editor) return;
    const current = (editor.getAttributes("link").href as string | undefined) ?? "";
    const raw = window.prompt("Link to (web address or email):", current);
    if (raw === null) return;
    const href = normalizeLink(raw);
    if (!href) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return;
    }
    if (editor.state.selection.empty && !editor.isActive("link")) {
      // Nothing selected: insert the address itself as the link text.
      editor.chain().focus().insertContent({ type: "text", text: raw.trim(), marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    }
  }

  const tb = (active: boolean) =>
    `rounded px-1.5 py-0.5 text-xs ${active ? "bg-brand-100 text-brand-700" : "text-slate-600 hover:bg-slate-100"} disabled:opacity-40`;
  const on = (name: string, attrs?: Record<string, unknown>) => !!editor?.isActive(name, attrs);

  return (
    <div className="rounded-md border border-slate-300 focus-within:border-brand-500">
      <div className="flex flex-wrap items-center gap-0.5 border-b border-slate-200 px-1.5 py-1" role="toolbar" aria-label="Formatting">
        <button type="button" aria-label="Bold" title="Bold" className={`${tb(on("bold"))} font-bold`} onClick={() => editor?.chain().focus().toggleBold().run()}>
          B
        </button>
        <button type="button" aria-label="Italic" title="Italic" className={`${tb(on("italic"))} italic`} onClick={() => editor?.chain().focus().toggleItalic().run()}>
          I
        </button>
        <button type="button" aria-label="Underline" title="Underline" className={`${tb(on("underline"))} underline`} onClick={() => editor?.chain().focus().toggleUnderline().run()}>
          U
        </button>
        <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
        <button type="button" aria-label="Bulleted list" title="Bulleted list" className={tb(on("bulletList"))} onClick={() => editor?.chain().focus().toggleBulletList().run()}>
          • List
        </button>
        <button type="button" aria-label="Numbered list" title="Numbered list" className={tb(on("orderedList"))} onClick={() => editor?.chain().focus().toggleOrderedList().run()}>
          1. List
        </button>
        <span className="mx-1 h-4 w-px bg-slate-200" aria-hidden="true" />
        <button type="button" aria-label="Link" title="Add or change a link (select text first)" className={tb(on("link"))} onClick={setLink}>
          🔗 Link
        </button>
        <button
          type="button"
          aria-label="Add picture or PDF"
          title="Add a picture or a PDF (or paste / drag one in)"
          className={tb(false)}
          onClick={() => fileRef.current?.click()}
        >
          📎 Picture / PDF
        </button>
        <TakePhotoButton className={tb(false)} onFiles={(files) => void insertPictures(files)} />
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,image/heic,image/heif,application/pdf,.pdf"
          multiple
          aria-label="Choose picture"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = "";
            void insertPictures(files);
          }}
        />
        {uploading > 0 && <span className="ml-auto text-xs text-slate-500">Uploading…</span>}
      </div>
      <EditorContent editor={editor} />
      {error && <p className="px-2.5 pb-1.5 text-xs text-red-600">{error}</p>}
    </div>
  );
}
