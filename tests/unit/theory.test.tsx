import { mkdtemp, mkdir, writeFile, rm, rename, symlink } from "node:fs/promises";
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
import userEvent from "@testing-library/user-event";
import { buildTheoryNavigation } from "@/lib/theory/navigation";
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
  it.each([
    "Un anello <strong>d'</strong>oro.",
    "Parlo <strong>con l'</strong>insegnante.",
    "<strong>L'</strong>ho letto.",
    "pre<strong>città  e più</strong>post / <strong>fine</strong>",
  ])("renders the exact inline bold span in %s", markdown => {
    const { container } = render(<TheoryMarkdown markdown={markdown} />);
    expect(container.querySelector("p")?.innerHTML).toBe(markdown);
  });
  it.each([
    "Prima <strong>aperto.",
    "Prima chiuso</strong>.",
    'Prima <strong class="evidenza">testo</strong>.',
    'Prima <strong>aperto <strong class="evidenza">testo</strong>.',
    "Prima <strong>uno\n\nDue</strong>.",
    "| A | B |\n| - | - |\n| <strong>uno | due</strong> |",
  ])("ignores an invalid strong pair in %s", markdown => {
    const { container } = render(<TheoryMarkdown markdown={markdown} />);
    expect(container.querySelector("strong")).toBeNull();
    expect(container.textContent).not.toContain("</strong>");
  });
  it("keeps Markdown and URL filtering inside supported strong spans and preserves code", () => {
    const code = "<strong>codice</strong>";
    const markdown = [
      'Prima <strong>*corsivo* **grassetto** [Interno](./seconda.md) [Pericoloso](javascript:alert%281%29) <em onclick="alert(1)">testo</em> <img src=x onerror=alert(1)></strong>.',
      "`" + code + "`",
      "```\n" + code + "\n```",
    ].join("\n\n");
    const { container } = render(<TheoryMarkdown markdown={markdown} />);
    expect(screen.getByText("corsivo").parentElement?.tagName).toBe("STRONG");
    expect(screen.getByText("grassetto").tagName).toBe("STRONG");
    expect(screen.getByRole("link", { name: "Interno" })).toHaveAttribute("href", "/teoria/seconda");
    expect(screen.queryByRole("link", { name: "Pericoloso" })).not.toBeInTheDocument();
    expect(screen.getByText("testo").tagName).toBe("STRONG");
    expect(container.querySelector("img,[onclick],[onerror]")).toBeNull();
    expect(Array.from(container.querySelectorAll("code"), element => element.textContent)).toEqual([code, code + "\n"]);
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

describe("hierarchical theory navigation", () => {
  it("discovers nested lessons, omits empty folders and rejects directory symlinks and duplicate basenames", async () => {
    const dir = await directory();
    await mkdir(path.join(dir, "tempi", "congiuntivo"), { recursive: true });
    await mkdir(path.join(dir, "vuota"));
    await writeFile(path.join(dir, "tempi", "congiuntivo", "presente.md"), "# Il presente\n\nTesto originale.");
    const outside = await directory();
    await writeFile(path.join(outside, "segreta.md"), "# Segreta");
    await symlink(outside, path.join(dir, "collegamento"));
    const lessons = await listLessons(dir);
    expect(lessons).toHaveLength(1);
    expect(await readLesson("presente", dir)).toMatchObject({ slug: "presente", title: "Il presente", folders: ["tempi", "congiuntivo"], markdown: "# Il presente\n\nTesto originale." });
    expect(buildTheoryNavigation(lessons)).toMatchObject([{ title: "Tempi", children: [{ title: "Congiuntivo", children: [{ slug: "presente" }] }] }]);
    await writeFile(path.join(dir, "presente.md"), "# Altro presente");
    await expect(listLessons(dir)).rejects.toThrow("stesso identificatore");
    await expect(readLesson("presente", dir)).rejects.toThrow("stesso identificatore");
  });
  it("sorts folders and titles deterministically and treats unusual labels as plain text", () => {
    const lessons = [{ slug: "z", title: "<script> & perché?", folders: ["grammatica_e-sintassi"] }, { slug: "b", title: "Beta" }, { slug: "a", title: "Alfa" }];
    expect(buildTheoryNavigation(lessons)).toEqual(buildTheoryNavigation([...lessons].reverse()));
    expect(buildTheoryNavigation(lessons)[0]).toMatchObject({ title: "Grammatica e sintassi" });
  });
  it("expands independently with keyboard controls, hides descendants and links each lesson once without previews", async () => {
    const user = userEvent.setup();
    render(<TheoryCatalog lessons={[
      { slug: "prima", title: "Prima lezione", markdown: "", summary: "Anteprima nascosta", level: "B2", folders: ["verbi", "congiuntivo"] },
      { slug: "seconda", title: "Seconda lezione", markdown: "", folders: ["pronomi"] },
    ]} />);
    const verbs = screen.getByRole("button", { name: "Verbi" });
    verbs.focus(); await user.keyboard("{Enter}");
    expect(verbs).toHaveAttribute("aria-expanded", "true");
    const nested = screen.getByRole("button", { name: "Congiuntivo" });
    expect(nested).toHaveAttribute("aria-expanded", "true");
    nested.focus(); await user.keyboard(" ");
    expect(screen.queryByRole("link", { name: "Prima lezione" })).not.toBeInTheDocument();
    await user.keyboard(" ");
    await user.click(screen.getByRole("button", { name: "Pronomi" }));
    expect(verbs).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Prima lezione" })).toHaveAttribute("href", "/teoria/prima");
    expect(screen.getAllByRole("link")).toHaveLength(2);
    expect(screen.queryByText("Anteprima nascosta")).not.toBeInTheDocument();
    expect(screen.queryByText(/B2/)).not.toBeInTheDocument();
    await user.click(verbs);
    expect(screen.queryByRole("link", { name: "Prima lezione" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Seconda lezione" })).toBeVisible();
    await user.click(verbs);
    expect(screen.getByRole("link", { name: "Prima lezione" })).toBeVisible();
  });

  it("searches titles and folder paths across closed topics and restores the previous selection", async () => {
    const user = userEvent.setup();
    render(<TheoryCatalog lessons={[
      { slug: "caffe", title: "Il caffè dell’amico", folders: ["lessico", "vita-quotidiana"], markdown: "Private text" },
      { slug: "articoli", title: "Gli articoli", folders: ["nomi"], markdown: "" },
      { slug: "base", title: "Introduzione", markdown: "" },
    ]} />);
    const search = screen.getByRole("searchbox");
    const nouns = screen.getByRole("button", { name: "Nomi" });
    await user.click(nouns);
    expect(screen.getByText("2 argomenti · 3 lezioni")).toBeVisible();
    await user.type(search, "vita CAFFE");
    expect(screen.getByRole("link", { name: "Il caffè dell’amico" })).toHaveAttribute("href", "/teoria/caffe");
    expect(screen.getByRole("heading", { name: "Lessico · Vita quotidiana" })).toBeVisible();
    expect(screen.getAllByRole("link")).toHaveLength(1);
    await user.clear(search);
    await user.type(search, "dell'amico");
    expect(screen.getByRole("link")).toHaveAttribute("href", "/teoria/caffe");
    await user.clear(search);
    await user.type(search, "Private text");
    expect(screen.getByText("Nessuna lezione trovata")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(search).toHaveFocus();
    expect(nouns).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("link", { name: "Gli articoli" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Introduzione" })).toBeVisible();
    expect(screen.queryByRole("link", { name: /caffè/ })).not.toBeInTheDocument();
  });

  it("switches the desktop panel with the keyboard and keeps the selected topic through search", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      const user = userEvent.setup();
      render(<TheoryCatalog lessons={[
        { slug: "prima", title: "Prima", folders: ["lessico"], markdown: "" },
        { slug: "seconda", title: "Seconda", folders: ["verbi", "tempi"], markdown: "" },
        { slug: "terza", title: "Terza", folders: ["verbi"], markdown: "" },
      ]} />);
      expect(screen.getByRole("button", { name: "Lessico, 1 lezione, 0 studiate" })).toHaveAttribute("aria-pressed", "true");
      const verbs = screen.getByRole("button", { name: "Verbi, 2 lezioni, 0 studiate" });
      verbs.focus();
      await user.keyboard("{Enter}");
      expect(verbs).toHaveFocus();
      expect(verbs).toHaveAttribute("aria-pressed", "true");
      expect(screen.getAllByRole("link")).toHaveLength(2);
      expect(screen.queryByRole("link", { name: "Prima" })).not.toBeInTheDocument();
      const search = screen.getByRole("searchbox");
      await user.type(search, "prima");
      expect(screen.getByRole("link")).toHaveAttribute("href", "/teoria/prima");
      await user.click(screen.getByRole("button", { name: "Cancella ricerca" }));
      expect(search).toHaveFocus();
      expect(verbs).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("link", { name: "Seconda" })).toHaveAttribute("href", "/teoria/seconda");
    } finally { vi.unstubAllGlobals(); }
  });
});
