import { describe, expect, it } from "vitest";
import { missingInspectionProperties } from "@/lib/inspections/property-sync";

const prop = (id: string, o: Partial<{ name: string | null; street1: string; city: string; state: string; zip: string; status: string }> = {}) => ({
  externalId: `pmilighthouse:property:${id}`,
  name: null,
  street1: `${id} Main St`,
  city: "Huntington",
  state: "NY",
  zip: "11743",
  status: "active",
  ...o,
});

describe("missingInspectionProperties", () => {
  it("adds active Rentvine properties the inspection list doesn't have, in the list's name/address format", () => {
    const out = missingInspectionProperties(
      [prop("12", { street1: "1 Blue Sky Ct" }), prop("5")],
      [{ rv_id: "5" }],
      []
    );
    expect(out).toEqual([{ rv_id: "12", name: "1 Blue Sky Ct", address: "1 Blue Sky Ct, Huntington, NY, 11743" }]);
  });

  it("uses the Rentvine property name when there is one", () => {
    expect(missingInspectionProperties([prop("7", { name: "The Oaks" })], [], [])[0].name).toBe("The Oaks");
  });

  it("skips inactive properties", () => {
    expect(missingInspectionProperties([prop("9", { status: "inactive" })], [], [])).toEqual([]);
  });

  it("skips a building whose units are already listed (unit-<id> rows)", () => {
    const out = missingInspectionProperties(
      [prop("81"), prop("82")],
      [{ rv_id: "unit-201" }],
      [{ unit_id: "201", property_external_id: "pmilighthouse:property:81" }]
    );
    expect(out.map((r) => r.rv_id)).toEqual(["82"]);
  });

  it("matches ids whether stored bare or prefixed", () => {
    expect(missingInspectionProperties([prop("12")], [{ rv_id: "12" }], [])).toEqual([]);
    expect(
      missingInspectionProperties([prop("81")], [{ rv_id: "unit-201" }], [{ unit_id: "201", property_external_id: "81" }])
    ).toEqual([]);
  });
});
