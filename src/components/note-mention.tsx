"use client";

import { forwardRef, useEffect, useImperativeHandle, useState, type MutableRefObject } from "react";
import Mention from "@tiptap/extension-mention";
import { ReactRenderer, type Editor } from "@tiptap/react";
import type { SuggestionOptions } from "@tiptap/suggestion";
import type { StaffMember } from "@/lib/work-order-notes";

// @mention support for the rich note editor. Typing "@" opens a typeahead of
// PM-Central staff; picking one drops a mention into the note AND marks that
// person to be emailed when the note is added (the server unions mentions into
// the recipients — see the notes routes). The mention node carries the
// person's email as `id`; `mentionEmails` reads them back out of the doc so the
// panel always has the current set (deletions included). The saved HTML degrades
// to plain "@Name" text after the server sanitizer, which is fine.

const MAX_SUGGESTIONS = 8;

// The emails of everyone mentioned in the editor right now, lower-cased + deduped.
export function mentionEmails(editor: Editor | null): string[] {
  if (!editor) return [];
  const set = new Set<string>();
  editor.state.doc.descendants((node) => {
    if (node.type.name === "mention") {
      const id = node.attrs?.id;
      if (typeof id === "string" && id.trim()) set.add(id.trim().toLowerCase());
    }
  });
  return [...set];
}

type Item = { name: string; email: string };

// The typeahead list. Exposes onKeyDown so the suggestion plugin can drive
// arrow/enter from the editor while the caret stays in the note.
const MentionList = forwardRef<
  { onKeyDown: (p: { event: KeyboardEvent }) => boolean },
  { items: Item[]; command: (item: Item) => void }
>(function MentionList({ items, command }, ref) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [items]);

  const pick = (i: number) => {
    const item = items[i];
    if (item) command(item);
  };

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (event.key === "ArrowDown") {
        setActive((a) => (a + 1) % Math.max(items.length, 1));
        return true;
      }
      if (event.key === "ArrowUp") {
        setActive((a) => (a - 1 + Math.max(items.length, 1)) % Math.max(items.length, 1));
        return true;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        pick(active);
        return true;
      }
      return false;
    },
  }));

  if (items.length === 0) {
    return (
      <div className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-400 shadow-lg">
        No one by that name.
      </div>
    );
  }
  return (
    <div role="listbox" aria-label="Mention someone" className="max-h-56 w-56 overflow-auto rounded-md border border-slate-200 bg-white py-1 text-sm shadow-lg">
      {items.map((it, i) => (
        <button
          type="button"
          role="option"
          aria-selected={i === active}
          key={it.email}
          onMouseEnter={() => setActive(i)}
          onClick={() => pick(i)}
          className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left ${i === active ? "bg-brand-50 text-brand-800" : "text-slate-700 hover:bg-slate-50"}`}
        >
          <span className="truncate">{it.name}</span>
        </button>
      ))}
    </div>
  );
});

function place(el: HTMLElement, rect: DOMRect | null) {
  if (!rect) return;
  el.style.left = `${rect.left + window.scrollX}px`;
  el.style.top = `${rect.bottom + window.scrollY + 4}px`;
}

// Builds the Mention extension; `staffRef` lets the live staff list reach the
// suggestion without rebuilding the editor.
export function mentionExtension(staffRef: MutableRefObject<StaffMember[]>) {
  const suggestion: Omit<SuggestionOptions<Item>, "editor"> = {
    char: "@",
    items: ({ query }) => {
      const q = query.trim().toLowerCase();
      const staff = staffRef.current ?? [];
      return staff
        .filter((s) => (q ? s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q) : true))
        .slice(0, MAX_SUGGESTIONS)
        .map((s) => ({ name: s.name, email: s.email }));
    },
    command: ({ editor, range, props }) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          { type: "mention", attrs: { id: props.email, label: props.name } },
          { type: "text", text: " " },
        ])
        .run();
    },
    render: () => {
      let component: ReactRenderer<{ onKeyDown: (p: { event: KeyboardEvent }) => boolean }> | null = null;
      let popup: HTMLDivElement | null = null;
      const cleanup = () => {
        popup?.remove();
        component?.destroy();
        popup = null;
        component = null;
      };
      return {
        onStart: (props) => {
          component = new ReactRenderer(MentionList, { props, editor: props.editor });
          popup = document.createElement("div");
          popup.style.position = "absolute";
          popup.style.zIndex = "60";
          popup.appendChild(component.element);
          document.body.appendChild(popup);
          place(popup, props.clientRect?.() ?? null);
        },
        onUpdate: (props) => {
          component?.updateProps(props);
          place(popup!, props.clientRect?.() ?? null);
        },
        onKeyDown: (props) => {
          if (props.event.key === "Escape") {
            cleanup();
            return true;
          }
          return component?.ref?.onKeyDown(props) ?? false;
        },
        onExit: cleanup,
      };
    },
  };

  return Mention.configure({
    // Just "mention" — the highlight is CSS (.rich-note .mention), so it looks
    // the same live and in the saved note (the sanitizer keeps only this class).
    HTMLAttributes: { class: "mention" },
    renderText: ({ node }) => `@${node.attrs.label ?? node.attrs.id}`,
    suggestion,
  });
}
