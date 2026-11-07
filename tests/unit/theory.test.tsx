import { mkdtemp, writeFile, rm, rename, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/catalog/queries", () => ({ getCatalog: vi.fn() }));
import { describeLesson, listLessons, readLesson, theoryDirectory } from "@/lib/theory/lessons";
import { TheoryMarkdown, theoryUrl } from "@/components/theory-markdown";
import { getExerciseLessons, getLessonExercise, publishedExerciseHref } from "@/lib/theory/associations";
import { getCatalog } from "@/lib/catalog/queries";
import type { CatalogQuiz } from "@/lib/catalog/catalog";
import { TheoryCatalog } from "@/components/theory-catalog";

const directories: string[] = [];
async function directory() { const dir = await mkdtemp(path.join(tmpdir(), "iip-theory-unit-")); directories.push(dir); return dir; }
afterEach(async () => { vi.unstubAllEnvs(); await Promise.all(directories.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
const catalog: CatalogQuiz[] = [{ slug: "congiuntivo-che-o-di-infinito", title: "Congiuntivo", description: null, level: null, primaryCategory: "grammar:congiuntivo", topic: null, categories: [], editions: [{ number: 1, title: "Che o di", questionCount: 1, categories: [] }] }];
describe("theory discovery", () => {
  it("supports an empty or absent folder", async () => {
    const dir = await directory(); expect(await listLessons(dir)).toEqual([]); expect(await listLessons(path.join(dir, "absent"))).toEqual([]);
  });
  it("discovers one and several lessons, ignores invalid files and follows rename/removal without a registry", async () => {
    const dir = await directory(); await writeFile(path.join(dir, "prima.md"), "# **Prima** lezione\n\nUna descrizione B1/B2.");
    expect((await listLessons(dir)).map(l => l.slug)).toEqual(["prima"]);
    await writeFile(path.join(dir, "seconda.md"), "# Seconda\n\nAltro testo.");
    await writeFile(path.join(dir, "senza-titolo.md"), "## Nessun H1"); await writeFile(path.join(dir, "Non-valido.md"), "# Ignorato"); await writeFile(path.join(dir, "script.mdx"), "# Ignorato");
    expect((await listLessons(dir)).map(l => l.slug)).toEqual(["prima", "seconda"]);
    expect(await readLesson("prima", dir)).toMatchObject({ title: "Prima lezione", summary: "Una descrizione B1/B2.", level: "B1/B2" });
    await rename(path.join(dir, "prima.md"), path.join(dir, "nuova.md")); expect(await readLesson("prima", dir)).toBeNull();
    await rm(path.join(dir, "nuova.md")); expect((await listLessons(dir)).map(l => l.slug)).toEqual(["seconda"]);
  });
  it.each(["../SPEC", "..", "%2e%2e", "a/b", "a\\b", "", "UPPER", "a.md", "a--b", "a".repeat(121)])("rejects invalid slug %s", async slug => { expect(await readLesson(slug, await directory())).toBeNull(); });
  it("does not follow symlinks or directories", async () => {
    const dir = await directory(); const outside = await directory(); await writeFile(path.join(outside, "private.md"), "# Privato");
    await symlink(path.join(outside, "private.md"), path.join(dir, "link.md")); expect(await readLesson("link", dir)).toBeNull(); expect(await listLessons(dir)).toEqual([]);
  });
  it("uses the first actual H1, handles setext headings, excludes code/HTML and bounds previews", () => {
    expect(describeLesson("test", "```\n# Non è il titolo\n```\n\nTitolo\n======\n\n" + "a".repeat(200))).toMatchObject({ title: "Titolo", summary: "a".repeat(177) + "…" });
    expect(describeLesson("test", "<h1>HTML</h1>")).toBeNull();
  });
  it("does not let an incomplete test opt-in select fixture content", () => {
    vi.stubEnv("IIP_THEORY_FIXTURES", "1"); vi.stubEnv("IIP_ABUSE_LOCAL_MODE", "isolated-test"); vi.stubEnv("TEST_DATABASE_URL", "");
    expect(theoryDirectory()).toBe(path.join(process.cwd(), "content/teoria"));
  });
  it("renders an empty catalog without placeholder lessons", () => {
    render(<TheoryCatalog lessons={[]} />); expect(screen.getByText(/Le lezioni di teoria saranno disponibili/)).toBeInTheDocument();
  });
});
describe("safe Markdown", () => {
  it("renders GFM features, native links and a keyboard scrollable table while omitting HTML and images", () => {
    render(<TheoryMarkdown markdown={'# Titolo\n\n## Sezione\n\n### Esempi\n\n**Forte** *corsivo* ~~barrato~~\n\n| A | B |\n| - | - |\n| uno | due |\n\n1. Primo\n\n- Voce\n\n> Citazione\n\n---\n\n[Interno](./seconda.md) [Esterno](https://example.org) [Pericoloso](javascript:alert%281%29)\n\n<script>window.BAD=1</script>\n<img src=x onerror=alert(1)>\n\n![Immagine](https://example.org/tracker)'} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Titolo"); expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("region")).toHaveAttribute("tabindex", "0"); expect(screen.getAllByRole("list")).toHaveLength(2);
    expect(screen.getByText("Forte").tagName).toBe("STRONG"); expect(screen.getByText("corsivo").tagName).toBe("EM"); expect(screen.getByText("barrato").tagName).toBe("DEL");
    expect(screen.getByRole("link", { name: "Interno" })).toHaveAttribute("href", "/teoria/seconda"); expect(screen.getByRole("link", { name: "Esterno" })).toHaveAttribute("rel", "noreferrer noopener");
    expect(screen.queryByRole("link", { name: "Pericoloso" })).not.toBeInTheDocument(); expect(document.querySelector("script,img")).toBeNull();
  });
  it.each(["javascript:alert(1)", "data:text/html,x", "vbscript:x", "//evil.example", "\\\\evil.example", "java\nscript:x", "file:///etc/passwd"])("rejects URL %s", url => expect(theoryUrl(url)).toBeUndefined());
  it.each([["seconda.md", "/teoria/seconda"], ["./seconda.md#esempi", "/teoria/seconda#esempi"], ["/teoria/seconda", "/teoria/seconda"], ["#esempi", "#esempi"]])("resolves %s", (url, expected) => expect(theoryUrl(url)).toBe(expected));
});
describe("exercise associations", () => {
  it("resolves only the configured nonempty published destination", () => {
    expect(publishedExerciseHref("congiuntivo-che-di-infinito", catalog)).toBe("/catalogo/congiuntivo-che-o-di-infinito/1");
    expect(publishedExerciseHref("sconosciuta", catalog)).toBeNull(); expect(publishedExerciseHref("congiuntivo-che-di-infinito", [])).toBeNull();
    expect(publishedExerciseHref("congiuntivo-che-di-infinito", [{ ...catalog[0], editions: [{ ...catalog[0].editions[0], questionCount: 0 }] }])).toBeNull();
  });
  it("fails gracefully on provider outages and omits missing lesson backlinks", async () => {
    vi.mocked(getCatalog).mockRejectedValueOnce(new Error("PRIVATE_DETAIL")); expect(await getLessonExercise("congiuntivo-che-di-infinito")).toBeNull();
    expect(await getExerciseLessons("missing-exercise", 1)).toEqual([]);
  });
});
