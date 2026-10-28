// Never load .env.local or reuse application/hosted credentials for test suites.
const endpoint = process.env.TEST_SUPABASE_URL;
if (!endpoint) {
  throw new Error("Set TEST_SUPABASE_URL to the disposable local Supabase endpoint before running database tests.");
}
const url = new URL(endpoint);
if (
  url.protocol !== "http:" ||
  !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
  url.username || url.password || url.pathname !== "/" || url.search || url.hash
) {
  throw new Error("Integration tests require a loopback HTTP Supabase URL; hosted endpoints are refused.");
}
