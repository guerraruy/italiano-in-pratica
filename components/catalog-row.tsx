"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { categoryHref, type QuickGroups } from "@/lib/catalog/catalog";
import { it } from "@/lib/strings/it";
import { practiceIt } from "@/lib/strings/practice-it";
import Link from "./page-link";
import { Spinner } from "./loading-indicator";
import styles from "./catalog-row.module.css";

const subjects = new Map([
  ["grammar:congiuntivo-che-di-infinito", ["#6346ba", "#f0ecff", "M5 4v5a3 3 0 0 0 3 3h8a3 3 0 0 1 3 3v5M5 20v-3m14-13v2a3 3 0 0 1-3 3h-1M2 7l3-3 3 3m8 0 3-3 3 3"]],
  ["conjugation", ["#215bcc", "#e8f1ff", "M4 10V8a3 3 0 0 1 3-3h12l-3-3m3 3-3 3M20 14v2a3 3 0 0 1-3 3H5l3 3m-3-3 3-3M8 12h8"]],
  ["grammar:preposizioni", ["#09705f", "#e2f6ef", "M10 7h6a2.5 2.5 0 0 1 0 5H8a2.5 2.5 0 0 0 0 5h6M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M20 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0"]],
  ["pronouns", ["#a44913", "#fff0df", "M20 12v2a3 3 0 0 1-3 3h-6l-6 4v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3v1M7 8h6M7 12h4M15 12l6-6m-4 0h4v4"]],
  ["grammar:pronomi-relativi", ["#0e6689", "#e3f5fc", "m10 13 4-4M7 12l-2 2a4 4 0 0 0 6 6l4-4a4 4 0 0 0 0-6m2 2 2-2a4 4 0 0 0-6-6l-4 4a4 4 0 0 0 0 6"]],
]);
const book = ["#215bcc", "#e8f1ff", "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"];
const arrow = "M4 12h16m-6-6 6 6-6 6";
function Icon({ path }: { path: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

export function CatalogRow({ id, title, initial, loadAction }: {
  id: string;
  title: string;
  initial?: QuickGroups;
  loadAction?: (id: string) => Promise<QuickGroups>;
}) {
  const panelId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [loaded, setLoaded] = useState<QuickGroups>();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const data = initial ?? loaded;
  const single = data && !data.next && data.groups.length === 1;
  const [color, backgroundColor, path] = subjects.get(id) ?? book;
  // Keep the first choice in view without scrolling past a long list.
  useEffect(() => {
    if (open) trigger.current?.parentElement?.querySelector("a")?.scrollIntoView?.({ block: "nearest" });
  }, [open]);

  const row = `category-row w-full min-h-12 ${styles.row}`;
  const label = <>
    <span className={styles.emblem} style={{ color, backgroundColor }}><Icon path={path} /></span>
    <span className={styles.name}>{title}</span>{" "}
  </>;

  if (single) return <li className={styles.item}>
    <Link href={data.groups[0].href} className={row} prefetch={false}>
      {label}<span className={styles.action}>{practiceIt.configure}</span><Icon path={arrow} />
    </Link>
  </li>;

  function toggle() {
    if (pending) return;
    if (data) { setOpen(!open); return; }
    if (!loadAction) return;
    setFailed(false);
    start(async () => {
      try {
        const result = await loadAction(id);
        if (!result.groups.length) { setFailed(true); return; }
        setLoaded(result);
        setOpen(true);
      } catch (error) {
        unstable_rethrow(error);
        setFailed(true);
      }
    });
  }

  return <li className={styles.item} onKeyDown={event => {
    if (event.key === "Escape" && open) {
      setOpen(false);
      trigger.current?.focus();
    }
  }}>
    <button ref={trigger} type="button" className={row} onClick={toggle}
      aria-expanded={open} aria-controls={panelId} aria-disabled={pending} aria-busy={pending}>
      {label}
      <span className={styles.count}>{pending ? it.loading.title : data && !data.next
        ? `${data.groups.length} ${it.catalog.groups}` : it.catalog.viewGroups}</span>
      {pending ? <Spinner /> : <Icon path="m6 9 6 6 6-6" />}
    </button>
    {failed && <p role="alert" className="px-5 pb-4 text-red-800">{it.catalog.groupsError}</p>}
    <div id={panelId} hidden={!open} className={styles.panel}>
      {open && data && <ul aria-label={title} className="divide-y divide-slate-200 rounded-xl border border-blue-100 bg-white">
        {data.groups.map(group => <li key={group.href}>
          <Link className={styles.group} href={group.href} prefetch={false}>
            <Icon path="M4 15 16 3l5 5-12 12-6 1 1-6Zm10-10 5 5M13 21h8" />
            <span className={styles.name}>{group.name}</span>{" "}
            <span className={styles.count}>{group.count === 1 ? it.catalog.availableQuestion : `${group.count} ${it.catalog.questions}`}</span>
            <Icon path={arrow} />
          </Link>
        </li>)}
        {data.next && <li><Link className="action-secondary w-full" href={`${categoryHref(id)}?cursor=${encodeURIComponent(data.next)}`}>
          {it.catalog.moreGroups}
        </Link></li>}
      </ul>}
    </div>
  </li>;
}
