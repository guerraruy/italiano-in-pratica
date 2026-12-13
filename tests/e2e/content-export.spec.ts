import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { openAdminAuthFixture } from "../fixtures/admin-auth";
import { readExportZip } from "../fixtures/export-zip";
let fixture: Awaited<ReturnType<typeof openAdminAuthFixture>>;
let admin: Awaited<ReturnType<typeof fixture.identity>>;
test.beforeAll(async () => { fixture = await openAdminAuthFixture(); admin = await fixture.identity(); });
test.afterAll(async () => { if (fixture) await fixture.close(); });
test("published-content export: authenticated ZIP download, manifest/persisted keys, mobile controls, safe failure and expired session", async ({ page, browser }, info) => {
  await page.goto("/admin"); await page.getByLabel("Indirizzo email").fill(admin.email); await page.getByLabel("Password", { exact: true }).fill(admin.password);
  await page.getByRole("button", { name: "Accedi", exact: true }).click(); await expect(page).toHaveURL("/admin");
  await page.getByRole("button", { name: "Altro", exact: true }).click();
  const button = page.getByRole("button", { name: "Esporta contenuti pubblicati", exact: true });
  await expect(button).toBeVisible(); await page.keyboard.press("Tab"); await button.focus();
  expect(await button.evaluate(e => getComputedStyle(e).outlineStyle)).toBe("solid");
  const bounds = (await button.boundingBox())!; expect(bounds.height).toBeGreaterThanOrEqual(44); expect(bounds.width).toBeGreaterThanOrEqual(44);
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const ready = page.waitForEvent("download");
  async function requestExport(retries = 3): Promise<import("@playwright/test").Response> {
    const received = page.waitForResponse(r => r.url().endsWith("/api/admin/content-export"));
    await button.press("Enter"); const response = await received;
    // Other browser suites publish their own groups concurrently. A real 409
    // must show the safe retry message; only a successful snapshot is decoded.
    if (response.status() === 409 && retries > 0) {
      await expect(page.getByRole("main").getByRole("alert")).toContainText("Scarica nuovamente");
      return requestExport(retries - 1);
    }
    return response;
  }
  const response = await requestExport(); expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store"); expect(response.headers()["content-type"]).toBe("application/zip");
  const download = await ready; expect(await download.failure()).toBeNull(); expect(download.suggestedFilename()).toBe("italiano-in-pratica-contenuti-pubblicati.zip");
  const bytes = await readFile((await download.path())!); expect(bytes).toEqual(await response.body());
  const files = readExportZip(bytes), manifest = JSON.parse(files.get("manifest.json")!.toString());
  // Full exact inventory is checked in sequential integration. Here compare
  // stable seed groups; another browser suite may remove its own group AFTER
  // the final server check. Every downloaded entry is still integrity checked.
  const expected = (await fixture.db.query("select id,active_revision_id from quiz_editions where visibility='published' and id::text like '30000000-%' order by id")).rows;
  expect(manifest.groups.map((g: { id: string; revisionId: string }) => ({ id: g.id, active_revision_id: g.revisionId }))).toEqual(expect.arrayContaining(expected));
  expect(files.size).toBe(manifest.groupCount + 1);
  expect(manifest.groups.reduce((n: number, g: { questionCount: number }) => n + g.questionCount, 0)).toBe(manifest.questionCount);
  for (const group of manifest.groups) {
    const file = files.get(group.file)!; expect(createHash("sha256").update(file).digest("hex")).toBe(group.sha256);
    const data = JSON.parse(file.toString()); expect(data.revision.id).toBe(group.revisionId); expect(data.questions).toHaveLength(group.questionCount);
    if (!expected.some(row => row.id === group.id)) continue;
    const key = (await fixture.db.query("select question_id,correct_option_id,accepted_answers from revision_answer_keys where revision_id=$1 order by question_id limit 1", [group.revisionId])).rows[0];
    const question = data.questions.find((q: { id: string }) => q.id === key.question_id);
    expect(question.type === "text-input" ? question.acceptedAnswers : question.correctOptionId).toEqual(key.accepted_answers ?? key.correct_option_id);
    expect(file.toString()).not.toMatch(/edited_by|fingerprint|password|access_token|refresh_token|@example.invalid/);
  }
  await expect(page.getByRole("status")).toContainText("Il download è stato avviato");
  await page.screenshot({ path: info.outputPath("published-content-export.png"), fullPage: true });
  await page.route("**/api/admin/content-export", route => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"private provider details"}' }));
  await button.click(); await expect(page.getByRole("main").getByRole("alert")).toContainText("Impossibile esportare"); await expect(page.getByRole("main").getByRole("alert")).toBeFocused(); await page.unroute("**/api/admin/content-export");
  const guest = await browser.newContext();
  const denied = await guest.request.get("http://127.0.0.1:3100/api/admin/content-export"); expect(denied.status()).toBe(401); expect(await denied.text()).not.toMatch(/acceptedAnswers|correctOptionId|explanation/); await guest.close();
  const downloads: string[] = []; page.on("download", () => downloads.push("unexpected"));
  await page.context().clearCookies(); await button.click(); await expect(page.getByRole("main").getByRole("alert")).toContainText("La sessione non è valida o è scaduta"); expect(downloads).toEqual([]);
});
