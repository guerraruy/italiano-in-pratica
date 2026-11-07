import { defineConfig } from "@playwright/test";
import { requireTestEnvironment } from "./tests/fixtures/test-environment";

requireTestEnvironment(true);

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    browserName: "chromium",
    locale: "it-IT",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "phone-360", testIgnore: "**/theory-exercises.spec.ts", use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
    { name: "phone-390", testIgnore: "**/theory-exercises.spec.ts", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
    { name: "iphone-393", testMatch: "**/category-regressions.spec.ts", use: { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } },
    { name: "tablet-768", testIgnore: "**/theory-exercises.spec.ts", use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: "desktop-1280", use: { viewport: { width: 1280, height: 900 } } },
    { name: "desktop-1536", testMatch: ["**/error-states.spec.ts", "**/theme.spec.ts", "**/category-groups.spec.ts", "**/quiz-interface.spec.ts", "**/conjugation-multi.spec.ts", "**/incremental-import.spec.ts", "**/registration.spec.ts", "**/account-approval.spec.ts", "**/saved-attempts.spec.ts", "**/history.spec.ts", "**/privacy.spec.ts"], use: { viewport: { width: 1536, height: 960 } } },
    { name: "reduced-motion-390", testIgnore: "**/theory-exercises.spec.ts", use: { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" } },
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100",
    // Test the current production build; never accidentally reuse another app.
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
