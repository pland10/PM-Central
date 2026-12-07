// LeadSimple calls for the meeting's "+ LS task": the people a task can be
// assigned to. (LeadSimple's API can't create manual tasks — the tasks wait in
// PM Central, src/lib/ls-task-queue-db.ts.) Server-only. Needs
// LEADSIMPLE_API_KEY (or LS_API_KEY) — the same key the text alerts use.

const LS_BASE = "https://api.leadsimple.com/rest";
// A catch-all LeadSimple account kept active but never assigned (also hidden
// in the Outlook add-in).
const HIDDEN_USER_IDS = new Set(["2dab89cd-ab11-4943-83a9-7070315a2e94"]);

export type LsUser = { id: string; name: string };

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
export function clearLsTodoCache() {
  usersCache = null;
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
