import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Globals are off, so Testing Library can't register its own cleanup.
afterEach(() => cleanup());

// Admin → Access: route/page tests run with enforcement OFF (the app's normal
// rules) unless they mock access themselves. Without this, the access check
// would try the real DB (mocked away in most tests), fail, and deny — correct
// fail-closed behaviour, but not what those tests are about. The access-db
// tests themselves use the real module (vi.unmock).
import { vi } from "vitest";
vi.mock("@/lib/access/access-db", async (orig) => ({
  ...(await orig<object>()),
  getEnforcement: vi.fn(async () => false),
}));
