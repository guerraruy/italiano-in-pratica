import "server-only";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { validTheorySlug } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";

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
    <Markdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={theoryUrl}
      components={{
        a: ({ href, children }) => href ? <a href={href} rel={/^https?:/i.test(href) ? "noreferrer noopener" : undefined}>{children}</a> : <span>{children}</span>,
        img: () => null,
        table: ({ children }) => <div className="theory-table" role="region" aria-label={theoryIt.table} tabIndex={0}><table>{children}</table></div>,
      }}>{markdown}</Markdown>
  </div>;
}
