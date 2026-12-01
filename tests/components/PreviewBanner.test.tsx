// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PreviewBanner } from "@/components/PreviewBanner";

afterEach(() => vi.unstubAllGlobals());

describe("PreviewBanner", () => {
  it("says whose view this is, and Exit ends the preview and returns to Access", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true }) }));
    vi.stubGlobal("fetch", fetchMock);
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    render(<PreviewBanner email="tech@pmi.com" roleName="Inspector" />);
    expect(screen.getByText(/previewing as/i)).toHaveTextContent("tech@pmi.com");
    expect(screen.getByText(/Inspector/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole("button", { name: /exit preview/i }));
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/access/preview", { method: "DELETE" });
    expect(assign).toHaveBeenCalledWith("/admin/access");
  });

  it("flags a person with no role", () => {
    render(<PreviewBanner email="new@pmi.com" roleName={null} />);
    expect(screen.getByText(/no role/i)).toBeInTheDocument();
  });
});
