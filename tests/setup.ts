import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { vi, afterEach } from "vitest";

afterEach(cleanup);

// Existing component/route units do not connect to PostgreSQL. Integration and
// abuse-controls units independently exercise the real guard and failure paths.
vi.mock("@/lib/abuse/limits", () => ({ guardAbuse: vi.fn(), guardAttempt: vi.fn() }));

// jsdom has no native dialog lifecycle; browser suites verify modal behavior.
if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
}
