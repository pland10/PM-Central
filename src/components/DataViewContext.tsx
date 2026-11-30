"use client";

import { createContext, useContext, type ReactNode } from "react";
import { ALL_DATA, type DataView } from "@/lib/access/data-view";

// Which sensitive data the signed-in person may see (Admin → Access), for
// hiding columns and the Excel export. The data itself is already removed on
// the server — this only tidies the UI. Defaults to everything (tests, pages
// outside the app shell).
const Ctx = createContext<DataView>(ALL_DATA);

export function DataViewProvider({ value, children }: { value: DataView; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useDataView = () => useContext(Ctx);

// Drop table columns whose data the person can't see (the values were already
// blanked on the server). rules: column key → data type it shows.
export function useVisibleColumns<C extends { key: string }>(columns: C[], rules: Record<string, keyof DataView>): C[] {
  const view = useDataView();
  return columns.filter((c) => !(c.key in rules) || view[rules[c.key]]);
}
