import Link from "@/components/page-link";
import "server-only";
import type { PhrasingContent, Root, RootContent } from "mdast";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { validTheorySlug } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";

function wrapStrongPairs(children: PhrasingContent[]): PhrasingContent[] {
  const result: PhrasingContent[] = [];
  const openings: { index: number; bare: boolean }[] = [];

  for (const child of children) {
    if ("children" in child) child.children = wrapStrongPairs(child.children);
    if (child.type === "html") {
      // Other spellings still consume their own closing tag so they cannot close a bare opener.
      if (/^<strong(?=[\s/>])/i.test(child.value) && !child.value.endsWith("/>")) {
        openings.push({ index: result.length, bare: child.value === "<strong>" });
      } else if (/^<\/strong\s*>$/i.test(child.value)) {
        const opening = openings.pop();
        if (opening?.bare && child.value === "</strong>") {
          const contents = result.splice(opening.index + 1);
          result[opening.index] = { type: "strong", children: contents };
          continue;
        }
      }
    }
    result.push(child);
  }

  return result;
}

function visitTheoryStrong(node: Root | RootContent): void {
  if (node.type === "paragraph" || node.type === "heading" || node.type === "tableCell") {
    node.children = wrapStrongPairs(node.children);
  } else if ("children" in node) {
    node.children.forEach(visitTheoryStrong);
  }
}

function remarkTheoryStrong() {
  return visitTheoryStrong;
}

export function theoryUrl(url: string): string | undefined {
  if (!url || /[\s\\\u0000-\u001f\u007f]/u.test(url) || url.startsWith("//")) return undefined;
  if (/^(https?:|mailto:)/i.test(url)) return url;
  if (url.startsWith("#")) return url;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  // Sibling Markdown links work both in repository readers and in the app.
  const match = /^(?:\.\/)?([a-z0-9-]+)(?:\.md)?(#[^\s]*)?$/.exec(url);
  return match && validTheorySlug(match[1]) ? `/teoria/${match[1]}${match[2] ?? ""}` : undefined;
}
export function TheoryMarkdown({ markdown }: { markdown: string }) {
  return <div className="theory-markdown">
    <Markdown remarkPlugins={[remarkGfm, remarkTheoryStrong]} skipHtml urlTransform={theoryUrl}
      components={{
        a: ({ href, children }) => href?.startsWith("/teoria/")
          ? <Link href={href} prefetch={false}>{children}</Link>
          : href ? <a href={href} rel={/^https?:/i.test(href) ? "noreferrer noopener" : undefined}>{children}</a> : <span>{children}</span>,
        img: () => null,
        table: ({ children }) => <div className="theory-table" role="region" aria-label={theoryIt.table} tabIndex={0}><table>{children}</table></div>,
      }}>{markdown}</Markdown>
  </div>;
}
