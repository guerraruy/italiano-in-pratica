import { expect, test, type Page } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { openAdminAuthFixture } from "../fixtures/admin-auth";

test.describe.configure({ mode: "default" });

let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => { await fixture?.close(); });

async function bounds(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const control of await page.locator("a:not(.skip-link), button, input").filter({ visible: true }).all()) {
    const box = await control.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
}

test("admin-auth: guest denial, Italian login, private dashboard, cookie refresh and logout", async ({ page, context }, testInfo) => {
  const denied = await page.request.get("/api/admin/quizzes");
  expect(denied.status()).toBe(401);
  expect(await denied.json()).toEqual({ error: "La sessione non è valida o è scaduta. Accedi di nuovo." });
  await page.goto("/admin");
  await expect(page).toHaveURL("/accedi");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Accesso amministratore");
  await page.getByLabel("Indirizzo email").fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Accedi", exact: true })).toBeFocused();
  expect(await page.getByRole("button", { name: "Accedi", exact: true }).evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
  expect(await page.getByLabel("Password", { exact: true }).evaluate((e) => getComputedStyle(e).fontSize)).toBe("16px");
  await bounds(page);
  await page.screenshot({ path: testInfo.outputPath("admin-login.png"), fullPage: true });
  const loginResponse = page.waitForResponse("**/api/auth/login");
  await page.keyboard.press("Enter");
  expect((await loginResponse).status()).toBe(200);
  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("region", { name: "Test e gruppi" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("Bozza");
  await expect(page.getByRole("main")).toContainText("Gruppo 2");
  await expect(page.getByRole("button", { name: /Importa|Pubblica|Modifica/ })).toHaveCount(0);
  await bounds(page);
  await page.screenshot({ path: testInfo.outputPath("admin-dashboard.png"), fullPage: true });
  const list = await page.request.get("/api/admin/quizzes");
  expect(list.status()).toBe(200);
  expect(list.headers()["cache-control"]).toContain("no-store");
  for (const marker of ["accepted_answers", "correct_option_id", "explanation", "import_origin", "edited_by", admin.email, admin.password]) expect(await list.text()).not.toContain(marker);
  const cookies = await context.cookies();
  const authCookie = cookies.find((cookie) => cookie.name.startsWith("sb-") && cookie.value.startsWith("base64-"));
  expect(authCookie).toBeDefined();
  expect(authCookie!.httpOnly).toBe(true);
  expect(authCookie!.sameSite).toBe("Lax");
  const session = JSON.parse(Buffer.from(authCookie!.value.slice(7), "base64url").toString());
  session.expires_at = 1; // expire the cookie's cached access session; real refresh token
  await context.addCookies([{ ...authCookie!, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` }]);
  const refreshed = await page.goto("/esercizi");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Scegli un esercizio");
  await page.goto("/admin");
  await expect(page.getByRole("region", { name: "Test e gruppi" })).toBeVisible();
  expect(refreshed!.headers()["cache-control"]).toContain("no-store");
  const updatedCookie = (await context.cookies()).find((cookie) => cookie.name === authCookie!.name)!;
  const updated = JSON.parse(Buffer.from(updatedCookie.value.slice(7), "base64url").toString());
  expect(updated.expires_at).toBeGreaterThan(Date.now() / 1000);
  await page.getByRole("button", { name: "Altro", exact: true }).click();
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await expect(page).toHaveURL("/accedi");
  expect((await page.request.get("/api/admin/quizzes")).status()).toBe(401);
  // A stale cookie with an expired access token and revoked refresh must fail.
  const parts = session.access_token.split(".");
  session.access_token = `${parts[0]}.${Buffer.from(JSON.stringify({ exp: 1 })).toString("base64url")}.${parts[2]}`;
  await context.addCookies([{ ...authCookie!, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}` }]);
  await page.goto("/admin");
  await expect(page).toHaveURL("/accedi");
  await context.clearCookies();
  await page.goto("/catalogo/ripasso-sintetico/1");
  await expect(page.getByRole("button", { name: "Inizia il test", exact: true })).toBeVisible();
});

test("admin-auth: wrong credentials, forged student metadata, server denial and safe outage", async ({ page, context }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1280", "Role matrix is covered once through HTTP and exhaustively in integration.");
  await page.goto("/accedi");
  await page.getByLabel("Indirizzo email").fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill("incorrect-password");
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toContainText("Accesso non riuscito.");
  const student = await fixture.identity("student");
  const client = fixture.client();
  const { data, error } = await client.auth.signInWithPassword({ email: student.email, password: student.password });
  expect(error).toBeNull();
  const server = createServerClient(process.env.TEST_SUPABASE_URL!, process.env.TEST_SUPABASE_PUBLISHABLE_KEY!, {
    cookies: {
      getAll: () => [],
      setAll: async (values) => { await context.addCookies(values.map(({ name, value }) => ({ name, value, url: "http://127.0.0.1:3100", httpOnly: true, sameSite: "Lax" }))); },
    },
  });
  await server.auth.setSession({ access_token: data.session!.access_token, refresh_token: data.session!.refresh_token });
  const denied = await page.request.get("/api/admin/quizzes");
  expect(denied.status()).toBe(403);
  await page.goto("/admin");
  await expect(page.getByText("Non hai i permessi per accedere all’amministrazione.", { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Bozza");
  await page.getByRole("button", { name: "Esci", exact: true }).click();
  await expect(page).toHaveURL("/accedi");
  await page.route("**/api/auth/login", (route) => route.fulfill({ status: 503, json: { error: "PRIVATE_PROVIDER_DETAIL" } }));
  await page.getByLabel("Indirizzo email").fill(admin.email);
  await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click();
  await expect(page.locator("form").getByRole("alert")).toHaveText("Il servizio di accesso non è disponibile. Riprova più tardi.");
});
