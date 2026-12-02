// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RentDepositEmailEditor } from "@/app/(app)/admin/rent-deposit-email/RentDepositEmailEditor";

const staff = [
  { name: "John Ray", email: "jr@pmi.com" },
  { name: "Pam", email: "pam@pmi.com" },
  { name: "Paul", email: "paul@pmi.com" },
];

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (_u: string, init?: RequestInit) => ({
    ok: true,
    json: async () => ({ recipients: JSON.parse(String(init?.body ?? "{}")).recipients ?? [] }),
  }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("RentDepositEmailEditor", () => {
  it("ticks the people already chosen", () => {
    render(<RentDepositEmailEditor staff={staff} initial={["jr@pmi.com"]} />);
    expect(screen.getByRole("checkbox", { name: /John Ray/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: /Pam/ })).not.toBeChecked();
  });

  it("saves the ticked people", async () => {
    const user = userEvent.setup();
    render(<RentDepositEmailEditor staff={staff} initial={["jr@pmi.com"]} />);
    await user.click(screen.getByRole("checkbox", { name: /Pam/ }));
    await user.click(screen.getByRole("checkbox", { name: /Paul/ }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/admin/rent-deposit-email");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ recipients: ["jr@pmi.com", "pam@pmi.com", "paul@pmi.com"] });
    expect(await screen.findByText(/Saved/)).toBeInTheDocument();
  });

  it("warns when nobody is chosen (the note is still added, just not emailed)", () => {
    render(<RentDepositEmailEditor staff={staff} initial={[]} />);
    expect(screen.getByText(/nobody is emailed/i)).toBeInTheDocument();
  });
});
