import "server-only";
import { open, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import path from "node:path";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import { localQuotaMode } from "@/lib/abuse/identity";

export type Lesson = { slug: string; title: string; summary?: string; level?: string; markdown: string; folders?: string[] };
export const validTheorySlug = (slug: string) => slug.length <= 120 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
// A fixed fixture folder is available only to the fully guarded disposable harness.
// No environment value or route parameter can select an arbitrary filesystem root.
export function theoryDirectory() {
  return theoryFixturesEnabled() ? path.join(process.cwd(), "tests/fixtures/theory") : path.join(process.cwd(), "content/teoria");
}
function theoryFixturesEnabled() { return process.env.IIP_THEORY_FIXTURES === "1" && process.env.IIP_ABUSE_LOCAL_MODE === "isolated-test" && localQuotaMode(); }

/** Route preflight avoids a streamed HTTP 200 for a missing dynamic lesson.
 * Recursive Markdown is included explicitly in the Node proxy package trace. */
export async function theoryRouteExists(slug: string) {
  if (!validTheorySlug(slug)) return false;
  return (await readLesson(slug)) !== null;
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
type LessonFile = { slug: string; filename: string; folders: string[] };

async function discoverFiles(directory: string, folders: string[] = []): Promise<LessonFile[]> {
  let entries;
  try { entries = await readdir(/* turbopackIgnore: true */ path.join(directory, ...folders), { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw new Error("Non è stato possibile caricare le lezioni.");
  }
  const files: LessonFile[] = [];
  for (const entry of entries) {
    // Never follow file or directory symlinks. Dot directories are not content.
    if (entry.isDirectory() && !entry.name.startsWith(".")) {
      files.push(...await discoverFiles(directory, [...folders, entry.name]));
    } else if (entry.isFile() && entry.name.endsWith(".md") && validTheorySlug(entry.name.slice(0, -3))) {
      files.push({ slug: entry.name.slice(0, -3), filename: path.join(directory, ...folders, entry.name), folders });
    }
  }
  return files;
}
async function uniqueFiles(directory: string) {
  const files = await discoverFiles(directory);
  const seen = new Set<string>();
  for (const file of files) {
    // Flat public URLs require globally unique basenames; never choose silently.
    if (seen.has(file.slug)) throw new Error("Due lezioni hanno lo stesso identificatore. Assegna nomi file univoci alle lezioni.");
    seen.add(file.slug);
  }
  return files;
}
async function loadLesson(source: LessonFile): Promise<Lesson | null> {
  let file;
  try {
    file = await open(/* turbopackIgnore: true */ source.filename, constants.O_RDONLY | constants.O_NOFOLLOW);
    if (!(await file.stat()).isFile()) return null;
    const lesson = describeLesson(source.slug, await file.readFile("utf8"));
    return lesson ? { ...lesson, folders: source.folders } : null;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw new Error("Non è stato possibile caricare la lezione.");
  } finally { await file?.close(); }
}
export async function readLesson(slug: string, directory = theoryDirectory()): Promise<Lesson | null> {
  if (!validTheorySlug(slug)) return null;
  const source = (await uniqueFiles(directory)).find(file => file.slug === slug);
  return source ? loadLesson(source) : null;
}
export async function listLessons(directory = theoryDirectory()): Promise<Lesson[]> {
  const lessons = await Promise.all((await uniqueFiles(directory)).map(loadLesson));
  return lessons.filter((lesson): lesson is Lesson => lesson !== null)
    .sort((a, b) => a.slug.localeCompare(b.slug, "it"));
}
