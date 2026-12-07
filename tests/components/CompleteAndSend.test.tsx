// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CompleteAndSend } from "@/app/(app)/inspections/CompleteAndSend";

const owners = [
  { name: "Ann Owner", email: "ann@owner.com" },
  { name: "Bob Owner", email: "bob@owner.com" },
];

afterEach(() => vi.unstubAllGlobals());

describe("CompleteAndSend", () => {
  it("has no owner option without the permission", () => {
    render(<CompleteAndSend id={1} photos={[]} sentAt={null} owners={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete & send" }));
    expect(screen.queryByText("Owner (office gets a copy)")).toBeNull();
  });

  it("sends to the ticked owners", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, sentAt: "2026-12-07T16:00:00Z" }) }));
    vi.stubGlobal("fetch", fetchMock);
    render(<CompleteAndSend id={1} photos={[]} sentAt={null} owners={owners} />);
    fireEvent.click(screen.getByRole("button", { name: "Complete & send" }));
    fireEvent.click(screen.getByLabelText("Owner (office gets a copy)"));
    fireEvent.click(screen.getByLabelText("Send to Bob Owner"));
    fireEvent.click(screen.getByRole("button", { name: "Send to owner" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    expect(body.toOwners).toEqual(["ann@owner.com"]);
  });

  it("says when Rentvine has no owner email, and shows past owner sends", () => {
    render(
      <CompleteAndSend
        id={1}
        photos={[]}
        sentAt={null}
        owners={[]}
        sends={[{ kind: "owner", sentBy: "jasper@pmilighthouse.com", recipients: ["ann@owner.com"], sentAt: "2026-12-07T16:00:00Z" }]}
      />,
    );
    expect(screen.getByText(/Sent to owner .* by jasper/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Complete & send" }));
    fireEvent.click(screen.getByLabelText("Owner (office gets a copy)"));
    expect(screen.getByText(/No owner email on file/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send to owner" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
