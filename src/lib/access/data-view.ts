import type { Access } from "@/lib/access/access";

// The "Sensitive data" rows of Admin → Access, as plain flags. Pages blank the
// fields a person can't see on the SERVER (redactRows) before anything reaches
// the browser; the client gets the same flags (AccessProvider) only to hide the
// now-empty columns and the Excel export button.

export interface DataView {
  tenantNames: boolean;
  tenantContact: boolean;
  tenantMoney: boolean;
  leaseTerms: boolean;
  ownerNames: boolean;
  ownerContact: boolean;
  prospects: boolean;
  export: boolean;
}

export type DataKey = keyof DataView;

export const ALL_DATA: DataView = {
  tenantNames: true,
  tenantContact: true,
  tenantMoney: true,
  leaseTerms: true,
  ownerNames: true,
  ownerContact: true,
  prospects: true,
  export: true,
};

export function dataViewOf(access: Access): DataView {
  const out = {} as DataView;
  for (const k of Object.keys(ALL_DATA) as DataKey[]) out[k] = access.can(`data.${k}`);
  return out;
}

// Null out each field whose data type the person can't see.
export function redactRows<T extends object>(rows: T[], view: DataView, rules: Partial<Record<keyof T, DataKey>>): T[] {
  const hidden = (Object.entries(rules) as Array<[keyof T, DataKey]>).filter(([, k]) => !view[k]).map(([f]) => f);
  if (!hidden.length) return rows;
  return rows.map((r) => {
    const copy = { ...r };
    for (const f of hidden) (copy as Record<keyof T, unknown>)[f] = null;
    return copy;
  });
}
