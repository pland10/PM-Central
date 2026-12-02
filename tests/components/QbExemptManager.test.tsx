// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QbExemptManager } from "@/app/(app)/admin/transaction-filters/QbExemptManager";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (_u: string, init: RequestInit) => ({ ok: true, json: async () => JSON.parse(String(init.body)) }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());
const sent = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body);

describe("Accounts that don't go into QuickBooks", () => {
  it("lists the accounts and warns when one matches no bank account", () => {
    render(<QbExemptManager initial={["Trust", "Old Trust"]} knownAccounts={["Trust", "Operating"]} />);
    expect(screen.getByText("Trust")).toBeInTheDocument();
    expect(screen.getByText(/Old Trust/).closest("li")).toHaveTextContent(/doesn.t match any account/i);
  });

  it("adds an account from the bank accounts and saves", async () => {
    const user = userEvent.setup();
    render(<QbExemptManager initial={["Trust"]} knownAccounts={["Trust", "Escrow - Standard", "Operating"]} />);
    await user.selectOptions(screen.getByLabelText("Add an account"), "Escrow - Standard");
    expect(sent()).toEqual({ accounts: ["Trust", "Escrow - Standard"] });
  });

  it("removes one and saves", async () => {
    const user = userEvent.setup();
    render(<QbExemptManager initial={["Trust", "Escrow - Standard"]} knownAccounts={["Trust", "Escrow - Standard"]} />);
    await user.click(screen.getByRole("button", { name: "Remove Trust" }));
    expect(sent()).toEqual({ accounts: ["Escrow - Standard"] });
    expect(screen.queryByRole("button", { name: "Remove Trust" })).toBeNull();
  });
});
