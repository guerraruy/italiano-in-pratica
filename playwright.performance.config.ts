import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

if (!/^iip-tests-[a-f0-9]{12}$/.test(process.env.SQS08F2_PROJECT ?? "")) throw Error("Exact disposable performance runner required");
export default defineConfig({ ...base, testMatch: "**/question-storage-learner-performance.spec.ts", retries: 0,
  use: { ...base.use, trace: "off", screenshot: "off" },
  webServer: { ...base.webServer, command: "SCALABLE_ADMIN_TRANSPORT_ENABLED=1 node --inspect=127.0.0.1:19229 node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3100" },
});
