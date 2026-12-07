import { etToUtcIso } from "@/lib/wo-visits";

// LeadSimple calls for the meeting's "+ LS task" (see ./ls-todo.ts): the people
// to assign, and creating a "ToDo Task" process. Server-only. Needs
// LEADSIMPLE_API_KEY (or LS_API_KEY) — the same key the text alerts use.

const LS_BASE = "https://api.leadsimple.com/rest";
// A catch-all LeadSimple account kept active but never assigned (also hidden
// in the Outlook add-in).
const HIDDEN_USER_IDS = new Set(["2dab89cd-ab11-4943-83a9-7070315a2e94"]);
const DUE_TIME = "17:00"; // New York

export type LsUser = { id: string; name: string };
type Result = { ok: true; id: string; link: string | null } | { ok: false; error: string };

const apiKey = () => process.env.LEADSIMPLE_API_KEY || process.env.LS_API_KEY || "";
const headers = () => ({ Authorization: `Bearer ${apiKey()}`, Accept: "application/json", "Content-Type": "application/json" });

async function get<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${LS_BASE}/${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, { headers: headers() });
    if (!res.ok) throw new Error(`LeadSimple /${path.split("?")[0]} HTTP ${res.status}`);
    const j = (await res.json()) as { data?: T[]; meta?: { total_pages?: number } };
    out.push(...(j.data ?? []));
    if (!j.meta?.total_pages || page >= j.meta.total_pages) break;
  }
  return out;
}

const TTL = 10 * 60 * 1000;
let usersCache: { at: number; users: LsUser[] } | null = null;
let targetCache: { at: number; typeId: string; stageId: string } | null = null;
export function clearLsTodoCache() {
  usersCache = null;
  targetCache = null;
}

export async function listLsUsers(): Promise<LsUser[]> {
  if (!apiKey()) throw new Error("LeadSimple isn't configured — set LEADSIMPLE_API_KEY.");
  if (usersCache && Date.now() - usersCache.at < TTL) return usersCache.users;
  const rows = await get<{ id: string; name?: string | null }>("users");
  const users = rows
    .filter((u) => u.id && !HIDDEN_USER_IDS.has(u.id))
    .map((u) => ({ id: String(u.id), name: (u.name ?? "").trim() || "Unnamed" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  usersCache = { at: Date.now(), users };
  return users;
}

// The "ToDo Task" process type and its working (open) stage.
async function todoTarget(): Promise<{ typeId: string; stageId: string } | null> {
  if (targetCache && Date.now() - targetCache.at < TTL) return targetCache;
  const types = await get<{ id: string; name?: string }>("process_types");
  const type = types.find((t) => (t.name ?? "").trim().toLowerCase() === "todo task");
  if (!type) return null;
  const stages = await get<{ id: string; status?: string }>(`process_types/${type.id}/stages`);
  const stage = stages.find((s) => s.status === "working") ?? stages[0];
  if (!stage) return null;
  targetCache = { at: Date.now(), typeId: type.id, stageId: stage.id };
  return targetCache;
}

// One POST, never retried: a retry after a slow/failed answer could create a
// second ToDo Task.
export async function createTodoTask(t: { name: string; comments: string; userId: string; date: string }): Promise<Result> {
  if (!apiKey()) return { ok: false, error: "LeadSimple isn't configured — set LEADSIMPLE_API_KEY." };
  try {
    const target = await todoTarget();
    if (!target) return { ok: false, error: 'No "ToDo Task" process type in LeadSimple.' };
    const res = await fetch(`${LS_BASE}/processes`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({
        process: {
          process_type_id: target.typeId,
          stage_id: target.stageId,
          name: t.name,
          comments: t.comments,
          user_id: t.userId,
          due_at: etToUtcIso(t.date, DUE_TIME),
        },
      }),
    });
    if (!res.ok) return { ok: false, error: `LeadSimple didn't create it (HTTP ${res.status}).` };
    const j = (await res.json()) as { data?: { id?: string; link?: string }; id?: string; link?: string };
    const p = j.data ?? j;
    return { ok: true, id: String(p.id ?? ""), link: p.link ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "LeadSimple request failed." };
  }
}
