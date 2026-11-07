import "server-only";
import { open, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { localQuotaMode } from "@/lib/abuse/identity";

export type Lesson = { slug: string; title: string; summary?: string; level?: string; markdown: string };
export const validTheorySlug = (slug: string) => slug.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
// A fixed fixture folder is available only to the fully guarded disposable harness.
// No environment value or route parameter can select an arbitrary filesystem root.
export function theoryDirectory() {
  return theoryFixturesEnabled() ? path.join(process.cwd(), "tests/fixtures/theory") : path.join(process.cwd(), "content/teoria");
}
function theoryFixturesEnabled() { return process.env.IIP_THEORY_FIXTURES === "1" && process.env.IIP_ABUSE_LOCAL_MODE === "isolated-test" && localQuotaMode(); }

/** Route preflight avoids a streamed HTTP 200 for a missing dynamic lesson.
 * These statically scoped reads also trace Markdown into the Node proxy package. */
export async function theoryRouteExists(slug: string) {
  if (!validTheorySlug(slug)) return false;
  let names;
  try {
    names = theoryFixturesEnabled()
      ? await readdir(path.join(process.cwd(), "tests/fixtures/theory"))
      : await readdir(path.join(process.cwd(), "content/teoria"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
  return names.includes(`${slug}.md`) && (await readLesson(slug)) !== null;
}
const parser = unified().use(remarkParse).use(remarkGfm);
type TextNode = { type: string; value?: string; children?: TextNode[] };
function plainText(node: TextNode): string {
  if (["html", "image"].includes(node.type)) return "";
  return node.value ?? node.children?.map(plainText).join("") ?? "";
}
export function describeLesson(slug: string, markdown: string): Lesson | null {
  const tree = parser.parse(markdown);
  const heading = tree.children.find(node => node.type === "heading" && node.depth === 1);
  const title = heading && plainText(heading).trim();
  if (!title) return null;
  const paragraph = tree.children.find(node => node.type === "paragraph" && plainText(node).trim());
  const preview = paragraph && plainText(paragraph).replace(/\s+/g, " ").trim();
  const levels = [...new Set(plainText(tree).match(/\bB[12]\b/g) ?? [])];
  return { slug, title, markdown, ...(preview ? { summary: preview.length > 180 ? `${preview.slice(0, 177).trimEnd()}…` : preview } : {}), ...(levels.length ? { level: levels.join("/") } : {}) };
}
export async function readLesson(slug: string, directory = theoryDirectory()): Promise<Lesson | null> {
  if (!validTheorySlug(slug)) return null;
  let file;
  try {
    // Reject symlinks as well as traversal; only regular top-level Markdown files.
    // Packaging is explicitly limited by outputFileTracingIncludes. The optional
    // directory is for isolated filesystem tests, never request input.
    file = await open(/* turbopackIgnore: true */ path.join(directory, `${slug}.md`), constants.O_RDONLY | constants.O_NOFOLLOW);
    if (!(await file.stat()).isFile()) return null;
    return describeLesson(slug, await file.readFile("utf8"));
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw new Error("Non è stato possibile caricare la lezione.");
  } finally { await file?.close(); }
}
export async function listLessons(directory = theoryDirectory()): Promise<Lesson[]> {
  let entries;
  try { entries = await readdir(/* turbopackIgnore: true */ directory, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Non è stato possibile caricare le lezioni.");
  }
  const lessons = await Promise.all(entries.filter(entry => entry.isFile() && entry.name.endsWith(".md"))
    .map(entry => readLesson(entry.name.slice(0, -3), directory)));
  return lessons.filter((lesson): lesson is Lesson => lesson !== null)
    .sort((a, b) => a.slug.localeCompare(b.slug, "it"));
}
