import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jsonResponse, stubFetch } from "../../helpers/fetch";

const findUnique = vi.fn();
const findFirst = vi.fn();
const queryRaw = vi.fn();
vi.mock("@/lib/prisma", () => ({
  prisma: {
    inspectProperty: { findUnique: (...a: unknown[]) => findUnique(...a) },
    property: { findFirst: (...a: unknown[]) => findFirst(...a) },
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
  },
}));
vi.mock("@/lib/http-retry", () => ({ fetchWithRetry: (url: string, init: RequestInit) => fetch(url, init) }));

import { inspectionOwners } from "@/lib/inspections/owner-email";

const owners = (list: { name: string; email: string | null }[]) => ({
  portfolio: { portfolioID: 7 },
  owners: list.map((c, i) => ({ owner: { contactID: i + 1 }, contact: { contactID: i + 1, name: c.name, firstName: "", lastName: "", email: c.email } })),
});

beforeEach(() => {
  vi.stubEnv("RENTVINE_API_KEY", "k");
  vi.stubEnv("RENTVINE_API_SECRET", "s");
  vi.stubEnv("RENTVINE_BASE_URL", "https://rv.example/api/manager");
  findUnique.mockResolvedValue({ rv_id: "62" });
  findFirst.mockResolvedValue({ portfolio: { externalId: "pmilighthouse:portfolio:7" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("inspectionOwners", () => {
  it("finds the property whatever its id format, and reads the owners' emails live from Rentvine", async () => {
    const fetchMock = stubFetch([[/\/portfolios\/7$/, jsonResponse(owners([{ name: "Taku Aoki", email: "Taku@Example.com" }]))]]);
    expect(await inspectionOwners(32)).toEqual([{ name: "Taku Aoki", email: "taku@example.com" }]);
    // Matches "62" or "pmilighthouse:property:62".
    expect(findFirst.mock.calls[0][0].where).toEqual({
      source: "rentvine",
      OR: [{ externalId: "62" }, { externalId: { endsWith: ":property:62" } }],
    });
    expect(String(fetchMock.mock.calls[0][0])).toBe("https://rv.example/api/manager/portfolios/7?includes=owners");
  });

  it("an inspection on a unit uses that unit's property", async () => {
    findUnique.mockResolvedValue({ rv_id: "unit-201" });
    queryRaw.mockResolvedValue([{ property_external_id: "pmilighthouse:property:81" }]);
    stubFetch([[/\/portfolios\/7$/, jsonResponse(owners([{ name: "A", email: "a@x.com" }]))]]);
    expect(await inspectionOwners(5)).toHaveLength(1);
    expect(findFirst.mock.calls[0][0].where.OR).toEqual([{ externalId: "81" }, { externalId: { endsWith: ":property:81" } }]);
  });

  it("asks Rentvine for the portfolio when PM Central doesn't have it", async () => {
    findFirst.mockResolvedValue(null);
    stubFetch([
      [/\/properties\/62$/, jsonResponse({ property: { propertyID: 62, portfolioID: 7 } })],
      [/\/portfolios\/7$/, jsonResponse(owners([{ name: "A", email: "a@x.com" }]))],
    ]);
    expect(await inspectionOwners(32)).toEqual([{ name: "A", email: "a@x.com" }]);
  });

  it("skips owners without a usable email and duplicates; empty when Rentvine fails", async () => {
    stubFetch([[/\/portfolios\/7$/, jsonResponse(owners([{ name: "A", email: "a@x.com" }, { name: "B", email: null }, { name: "C", email: "A@x.com" }, { name: "D", email: "nope" }]))]]);
    expect((await inspectionOwners(32)).map((o) => o.email)).toEqual(["a@x.com"]);
    stubFetch([[/\/portfolios\/7$/, jsonResponse({ error: "boom" }, { status: 500 })]]);
    expect(await inspectionOwners(32)).toEqual([]);
  });
});
