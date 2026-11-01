import { expect, it } from "vitest";
import { requireTestEnvironment } from "../fixtures/test-environment";
const isolated = {
  TEST_SUPABASE_URL: "http://127.0.0.1:55421", TEST_DATABASE_URL: "postgresql://postgres:local@127.0.0.1:55422/postgres",
  TEST_SUPABASE_PUBLISHABLE_KEY: "test-public", TEST_SUPABASE_SERVICE_ROLE_KEY: "test-private",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55421", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-public",
  SUPABASE_SERVICE_ROLE_KEY: "test-private", ATTEMPT_SIGNING_SECRET: "a".repeat(64),
};
it("accepts the isolated database and browser using the same credentials", () => {
  expect(() => requireTestEnvironment(false, isolated)).not.toThrow();
  expect(() => requireTestEnvironment(true, isolated)).not.toThrow();
});
it.each([
  {},
  { TEST_SUPABASE_URL: "http://127.0.0.1:55321" },
  { TEST_DATABASE_URL: "postgresql://postgres:local@127.0.0.1:55322/postgres" },
  { TEST_SUPABASE_URL: "https://example.supabase.co" },
  { TEST_DATABASE_URL: "postgresql://postgres:local@remote:55422/postgres" },
  { TEST_DATABASE_URL: `${isolated.TEST_DATABASE_URL}?options=-csearch_path=public` },
  { TEST_SUPABASE_URL: "http://127.0.0.1:55421/private" },
  { TEST_SUPABASE_SERVICE_ROLE_KEY: "" },
])("rejects absent, everyday, hosted and malformed database configuration: %j", (changes) => {
  expect(() => requireTestEnvironment(false, Object.keys(changes).length ? { ...isolated, ...changes } : {})).toThrow("isolated test stack");
});
it.each([
  { NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:55321" },
  { NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "everyday-public" },
  { SUPABASE_SERVICE_ROLE_KEY: "everyday-private" },
  { ATTEMPT_SIGNING_SECRET: "" },
])("rejects a browser build/server aimed at another dataset: %j", (changes) => {
  expect(() => requireTestEnvironment(true, { ...isolated, ...changes })).toThrow("isolated test stack");
});
