"use client";

import { Fragment, useMemo, useState } from "react";
import type { Area, Grants, Level } from "@/lib/access/policy";
import type { AccessRole, AuditEntry } from "@/lib/access/access-db";

// Admin → Access: People (who holds which role), Roles (the grid of what each
// role can see and change), Activity (audit log), Settings (enforcement).

export interface AccessUserRow {
  email: string;
  name: string;
  lastSignIn: string | null;
  roleId: string | null;
  owner: boolean;
}

export interface AccessData {
  catalog: Area[];
  roles: AccessRole[];
  users: AccessUserRow[];
  audit: AuditEntry[];
  enforce: boolean;
  enforcementReady: boolean;
}

type Tab = "People" | "Roles" | "Activity" | "Settings";
const TABS: Tab[] = ["People", "Roles", "Activity", "Settings"];

async function post(body: unknown): Promise<string | null> {
  const res = await fetch("/api/admin/access", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return null;
  const j = (await res.json().catch(() => ({}))) as { error?: string };
  return j.error || `Couldn't save (HTTP ${res.status}).`;
}

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never";

export function AccessManager({ initial }: { initial: AccessData }) {
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState<Tab>("People");
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    const res = await fetch("/api/admin/access", { cache: "no-store" });
    const j = (await res.json().catch(() => null)) as AccessData | null;
    if (j && Array.isArray(j.roles)) setData(j);
  }

  return (
    <div>
      <div role="tablist" className="mb-4 flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
              tab === t ? "border-brand-600 text-brand-700" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {t}
          </button>
        ))}
      </div>
      {error && (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      )}
      {tab === "People" && <People data={data} setData={setData} setError={setError} />}
      {tab === "Roles" && <Roles data={data} reload={reload} setError={setError} />}
      {tab === "Activity" && <Activity audit={data.audit} roles={data.roles} />}
      {tab === "Settings" && <Settings data={data} reload={reload} setError={setError} />}
    </div>
  );
}

function People({
  data,
  setData,
  setError,
}: {
  data: AccessData;
  setData: (d: AccessData) => void;
  setError: (e: string | null) => void;
}) {
  const [q, setQ] = useState("");
  const shown = data.users.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(q.trim().toLowerCase()));

  async function preview(email: string) {
    setError(null);
    const res = await fetch("/api/admin/access/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    if (!res.ok) return setError("Couldn't start the preview.");
    window.location.assign("/");
  }

  async function assign(email: string, roleId: string | null) {
    setError(null);
    const prev = data;
    setData({ ...data, users: data.users.map((u) => (u.email === email ? { ...u, roleId } : u)) });
    const err = await post({ action: "setUserRole", email, roleId });
    if (err) {
      setError(err);
      setData(prev);
    }
  }

  return (
    <div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search people"
        className="mb-3 w-full max-w-xs rounded-md border border-slate-300 px-3 py-1.5 text-sm"
      />
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Name</th>
              <th className="px-3 py-2">Email</th>
              <th className="px-3 py-2">Last sign-in</th>
              <th className="px-3 py-2">Role</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((u) => (
              <tr key={u.email}>
                <td className="px-3 py-2 font-medium text-slate-800">{u.name}</td>
                <td className="px-3 py-2 text-slate-600">{u.email}</td>
                <td className="px-3 py-2 text-slate-500">{when(u.lastSignIn)}</td>
                <td className="px-3 py-2">
                  {u.owner ? (
                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Owner · full access</span>
                  ) : (
                    <div className="flex items-center gap-2">
                    <select
                      aria-label={`Role for ${u.name}`}
                      value={u.roleId ?? ""}
                      onChange={(e) => assign(u.email, e.target.value || null)}
                      className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                    >
                      <option value="">No role (no access once enforced)</option>
                      {data.roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => preview(u.email)}
                      aria-label={`Preview as ${u.name}`}
                      title="See the app exactly as this person's role allows"
                      className="rounded-md border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:border-brand-500 hover:text-brand-600"
                    >
                      Preview
                    </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const LABEL: Record<Level, string> = { none: "—", view: "View", edit: "Edit" };

function Roles({ data, reload, setError }: { data: AccessData; reload: () => Promise<void>; setError: (e: string | null) => void }) {
  const [edits, setEdits] = useState<Record<string, Grants>>({});
  const [saving, setSaving] = useState(false);
  const [newName, setNewName] = useState("");

  const sections = useMemo(() => {
    const out: Array<[string, Area[]]> = [];
    for (const a of data.catalog) {
      const s = out.find(([name]) => name === a.section);
      if (s) s[1].push(a);
      else out.push([a.section, [a]]);
    }
    return out;
  }, [data.catalog]);

  const grantsOf = (r: AccessRole): Grants => ({ ...r.grants, ...(edits[r.id] ?? {}) });
  const levelOf = (g: Grants, a: Area): Level => g[a.key] ?? "none";
  const dirty = Object.keys(edits).length > 0;

  function set(role: AccessRole, key: string, level: Level) {
    const next = { ...(edits[role.id] ?? {}), [key]: level };
    setEdits({ ...edits, [role.id]: next });
  }

  async function save() {
    setSaving(true);
    setError(null);
    for (const r of data.roles) {
      if (!edits[r.id]) continue;
      const grants = Object.fromEntries(Object.entries(grantsOf(r)).filter(([, v]) => v && v !== "none")) as Grants;
      const err = await post({ action: "saveRole", role: { id: r.id, name: r.name, description: r.description, grants } });
      if (err) {
        setError(err);
        setSaving(false);
        return;
      }
    }
    setEdits({});
    await reload();
    setSaving(false);
  }

  async function addRole() {
    const name = newName.trim();
    if (!name) return;
    setError(null);
    const err = await post({ action: "saveRole", role: { name, description: "", grants: {} } });
    if (err) return setError(err);
    setNewName("");
    await reload();
  }

  async function remove(r: AccessRole) {
    if (!window.confirm(`Delete the role "${r.name}"?`)) return;
    setError(null);
    const err = await post({ action: "deleteRole", id: r.id });
    if (err) return setError(err);
    await reload();
  }

  async function seed() {
    setError(null);
    const err = await post({ action: "seed" });
    if (err) return setError(err);
    await reload();
  }

  if (!data.roles.length) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-6 text-sm text-slate-600">
        <p className="mb-3">No roles yet. Start from the five starter roles (Admin, Office staff, Accounting, Inspector, External) and edit them, or add your own.</p>
        <button onClick={seed} className="rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700">
          Add starter roles
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New role name"
          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm"
        />
        <button onClick={addRole} className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
          Add role
        </button>
        <div className="ml-auto flex items-center gap-2">
          {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
          <button
            onClick={save}
            disabled={!dirty || saving}
            className="rounded-md bg-brand-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-40"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
      <div className="max-h-[70vh] overflow-auto rounded-lg border border-slate-200">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 z-10 bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-3 py-2 uppercase tracking-wide">Area</th>
              {data.roles.map((r) => (
                <th key={r.id} className="px-3 py-2 align-bottom">
                  <div className="font-semibold text-slate-800">{r.name}</div>
                  <div className="font-normal">
                    {r.users} {r.users === 1 ? "person" : "people"} ·{" "}
                    <button onClick={() => remove(r)} className="text-red-600 hover:underline">
                      delete
                    </button>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sections.map(([section, areas]) => (
              <Fragment key={section}>
                <tr>
                  <td colSpan={data.roles.length + 1} className="bg-slate-100 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {section}
                  </td>
                </tr>
                {areas.map((a) => (
                  <tr key={a.key} className="border-t border-slate-100">
                    <td className={`px-3 py-1.5 ${a.parent ? "pl-8" : ""}`}>
                      <div className="text-slate-800">{a.label}</div>
                      {a.description && <div className="text-xs text-slate-500">{a.description}</div>}
                    </td>
                    {data.roles.map((r) => {
                      const g = grantsOf(r);
                      const parent = a.parent ? data.catalog.find((p) => p.key === a.parent) : undefined;
                      const blocked = parent ? levelOf(g, parent) === "none" : false;
                      const lvl = levelOf(g, a);
                      return (
                        <td key={r.id} className="px-3 py-1.5">
                          <select
                            aria-label={`${r.name}: ${a.label}`}
                            value={blocked ? "none" : lvl}
                            disabled={blocked}
                            title={blocked ? `Needs "${parent!.label}" first` : undefined}
                            onChange={(e) => set(r, a.key, e.target.value as Level)}
                            className={`rounded-md border px-2 py-1 text-sm disabled:opacity-40 ${
                              lvl === "edit"
                                ? "border-emerald-300 bg-emerald-50"
                                : lvl === "view"
                                  ? "border-sky-300 bg-sky-50"
                                  : "border-slate-200"
                            }`}
                          >
                            <option value="none">{LABEL.none}</option>
                            {a.levels.map((l) => (
                              <option key={l} value={l}>
                                {LABEL[l]}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function describe(e: AuditEntry, roles: AccessRole[]): string {
  const d = (e.detail ?? {}) as Record<string, unknown>;
  const roleName = (id: unknown) => roles.find((r) => r.id === id)?.name ?? (id ? String(id) : "no role");
  switch (e.action) {
    case "user.role":
      return `set ${e.target} to ${roleName(d.role)}`;
    case "role.save":
      return `saved role ${typeof d.name === "string" ? d.name : e.target}`;
    case "role.delete":
      return `deleted role ${e.target}`;
    case "enforce":
      return `turned enforcement ${e.target}`;
    default:
      return `${e.action} ${e.target}`;
  }
}

function Activity({ audit, roles }: { audit: AuditEntry[]; roles: AccessRole[] }) {
  if (!audit.length) return <p className="text-sm text-slate-500">No changes yet.</p>;
  return (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
      {audit.map((e, i) => (
        <li key={i} className="flex gap-3 px-3 py-2">
          <span className="w-36 shrink-0 text-slate-500">{when(e.at)}</span>
          <span className="text-slate-800">
            <span className="font-medium">{e.actor ?? "someone"}</span> {describe(e, roles)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Settings({ data, reload, setError }: { data: AccessData; reload: () => Promise<void>; setError: (e: string | null) => void }) {
  const noRole = data.users.filter((u) => !u.owner && !u.roleId);
  const owners = data.users.filter((u) => u.owner);

  async function toggle(on: boolean) {
    if (on && !window.confirm(`Turn on enforcement? ${noRole.length} people without a role will lose access.`)) return;
    setError(null);
    const err = await post({ action: "enforce", on });
    if (err) return setError(err);
    await reload();
  }

  return (
    <div className="max-w-2xl space-y-6 text-sm text-slate-700">
      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Enforcement: {data.enforce ? "on" : "off"}</h2>
        {data.enforce ? (
          <p className="mb-2">Everyone except owners gets only what their role allows. People without a role see nothing.</p>
        ) : (
          <p className="mb-2">
            Off: the app&apos;s current rules still apply (admins see everything; others see everything except Admin and
            Accounting). Set up roles and assign people first.
          </p>
        )}
        {!data.enforcementReady && !data.enforce && (
          <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-amber-800">
            Not available yet — sections are being connected to these settings. You can set up roles and people now.
          </p>
        )}
        {!data.enforce && noRole.length > 0 && (
          <p className="mb-2 text-slate-500">
            {noRole.length} {noRole.length === 1 ? "person has" : "people have"} no role: {noRole.map((u) => u.name).join(", ")}.
          </p>
        )}
        {data.enforce ? (
          <button onClick={() => toggle(false)} className="rounded-md border border-slate-300 px-3 py-1.5 hover:bg-slate-50">
            Turn off enforcement
          </button>
        ) : (
          <button
            onClick={() => toggle(true)}
            disabled={!data.enforcementReady}
            className="rounded-md bg-brand-600 px-3 py-1.5 font-medium text-white hover:bg-brand-700 disabled:opacity-40"
          >
            Turn on enforcement
          </button>
        )}
      </section>
      <section>
        <h2 className="mb-1 font-semibold text-slate-900">Owners</h2>
        <p className="mb-2">
          Owners always have full access, so nobody can lock them out of this page. Set by <code>ACCESS_OWNER_EMAILS</code> in
          Vercel (until then, every admin is an owner).
        </p>
        <p className="text-slate-500">{owners.length ? owners.map((u) => u.name).join(", ") : "None found."}</p>
      </section>
    </div>
  );
}
