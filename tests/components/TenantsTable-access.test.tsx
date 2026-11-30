// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TenantsTable } from "@/app/(app)/tenants/TenantsTable";
import { DataViewProvider } from "@/components/DataViewContext";
import { ALL_DATA } from "@/lib/access/data-view";

const rows = [
  { id: "1", contactId: "c1", name: "Ann Tenant", email: null, phone: null, propertyId: "p1", propertyAddress: "1 Main St", startISO: null, endISO: null, status: "active" },
];

describe("Tenants table — Admin → Access", () => {
  it("shows contact and lease-term columns with full access", () => {
    render(<TenantsTable rows={rows} />);
    expect(screen.getByRole("columnheader", { name: /contact/i })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /lease term/i })).toBeInTheDocument();
  });

  it("drops them without tenant contact info / lease terms", () => {
    render(
      <DataViewProvider value={{ ...ALL_DATA, tenantContact: false, leaseTerms: false }}>
        <TenantsTable rows={rows} />
      </DataViewProvider>
    );
    expect(screen.queryByRole("columnheader", { name: /contact/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: /lease term/i })).not.toBeInTheDocument();
    expect(screen.getByText("Ann Tenant")).toBeInTheDocument();
  });
});
