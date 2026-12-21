// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TakePhotoButton } from "@/components/TakePhotoButton";

describe("TakePhotoButton", () => {
  it("opens the back camera straight away (capture) for one picture", () => {
    render(<TakePhotoButton onFiles={() => {}} />);
    const input = screen.getByLabelText("Take photo") as HTMLInputElement;
    expect(input.type).toBe("file");
    expect(input.getAttribute("capture")).toBe("environment");
    expect(input.getAttribute("accept")).toBe("image/*");
    expect(input.multiple).toBe(false);
  });

  it("hands the photo taken to onFiles", async () => {
    const onFiles = vi.fn();
    render(<TakePhotoButton onFiles={onFiles} />);
    const photo = new File(["x"], "IMG_1.jpg", { type: "image/jpeg" });
    await userEvent.upload(screen.getByLabelText("Take photo"), photo);
    expect(onFiles).toHaveBeenCalledWith([photo]);
  });

  it("shows only on touch screens (phones, tablets)", () => {
    render(<TakePhotoButton onFiles={() => {}} />);
    const btn = screen.getByText(/Take photo/).closest("label")!;
    expect(btn.className).toMatch(/\bhidden\b/);
    expect(btn.className).toContain("[@media(pointer:coarse)]:inline-flex");
  });
});
