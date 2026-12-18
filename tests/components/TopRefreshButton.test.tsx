// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TopRefreshButton } from "@/components/TopRefreshButton";

const realLocation = window.location;
afterEach(() => {
  Object.defineProperty(window, "location", { value: realLocation, configurable: true });
});

describe("TopRefreshButton", () => {
  it("reloads the page from the top bar", async () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", { value: { ...realLocation, reload }, configurable: true });
    render(<TopRefreshButton />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Refresh page" }));
    expect(reload).toHaveBeenCalledOnce();
  });
});
