// Pure access rules (no I/O) — see ./catalog.ts for the areas and ./access.ts
// for how a signed-in user's grants are loaded.
//
// An Area is something that can be secured: a section of the app
// ("properties") or a kind of data inside one ("properties.owners"). A role
// grants each area none / view / edit.
//   - Top-level areas: what the role grants, else none (default deny).
//   - Sub-areas: never more than their parent. When the role doesn't set one,
//     a sensitive sub-area is none; any other follows its parent.
//   - Capped at the levels the area supports (owner contact info is view-only).

export type Level = "none" | "view" | "edit";
export type Grants = Partial<Record<string, Level>>;

export interface Area {
  key: string;
  section: string; // grouping in the admin grid
  label: string;
  description?: string;
  parent?: string;
  levels: Array<"view" | "edit">;
  sensitive?: boolean; // hidden unless granted explicitly
  // Who has it while enforcement is off (the app's rules before Access existed):
  // everyone signed in, admins, the Accounting list, or the draw approvers.
  legacy: "all" | "admin" | "accounting" | "approver";
}

const RANK: Record<Level, number> = { none: 0, view: 1, edit: 2 };
export const atLeast = (have: Level, need: Level) => RANK[have] >= RANK[need];
const min = (a: Level, b: Level): Level => (RANK[a] <= RANK[b] ? a : b);

function cap(area: Area, level: Level): Level {
  if (level === "edit" && !area.levels.includes("edit")) return area.levels.includes("view") ? "view" : "none";
  return level;
}

export function levelFor(catalog: Area[], grants: Grants, key: string): Level {
  const area = catalog.find((a) => a.key === key);
  if (!area) return "none";
  const own = grants[key];
  if (!area.parent) return cap(area, own ?? "none");
  const parent = levelFor(catalog, grants, area.parent);
  const wanted: Level = own ?? (area.sensitive ? "none" : parent);
  return cap(area, min(wanted, parent));
}
