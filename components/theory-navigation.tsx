"use client";

import Link from "@/components/page-link";
import { useId, useState } from "react";
import type { TheoryNode } from "@/lib/theory/navigation";

const row = "flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-left transition-colors duration-150 hover:bg-primary-soft focus-visible:bg-primary-soft motion-reduce:transition-none";

function NavigationItem({ node }: { node: TheoryNode }) {
  const [expanded, setExpanded] = useState(false);
  const childrenId = useId();
  if (node.kind === "lesson") return <li className="min-w-0">
    <Link href={`/teoria/${node.slug}`} className={`${row} text-primary-ink`}>
      <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M14 2H6v20h12V6z M14 2v5h4 M9 12h6 M9 16h6" /></svg>
      <span className="min-w-0 [overflow-wrap:anywhere]">{node.title}</span>
    </Link>
  </li>;
  return <li className="min-w-0">
    <button type="button" className={`${row} font-semibold text-stone-800`} aria-expanded={expanded} aria-controls={childrenId} onClick={() => setExpanded(value => !value)}>
      <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={expanded ? "m6 9 6 6 6-6" : "m9 6 6 6-6 6"} /></svg>
      <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M3 20V4h7l2 3h9v13z" /></svg>
      <span className="min-w-0 [overflow-wrap:anywhere]">{node.title}</span>
    </button>
    <ul id={childrenId} hidden={!expanded} className="ml-3 border-l border-stone-200 pl-1 sm:ml-5 sm:pl-2">
      {node.children.map(child => <NavigationItem key={`${child.kind}:${child.id}`} node={child} />)}
    </ul>
  </li>;
}
export function TheoryNavigation({ nodes }: { nodes: TheoryNode[] }) {
  return <nav aria-label="Lezioni di teoria" className="mt-6 rounded-lg border border-stone-200 bg-white p-2 sm:p-3">
    <ul>{nodes.map(node => <NavigationItem key={`${node.kind}:${node.id}`} node={node} />)}</ul>
  </nav>;
}
