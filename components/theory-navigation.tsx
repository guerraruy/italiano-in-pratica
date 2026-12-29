"use client";

import { createContext, useContext, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "@/components/page-link";
import { theoryIt } from "@/lib/strings/theory-it";
import type { TheoryNode } from "@/lib/theory/navigation";
import { lessonState, needsReview, type TheoryMarks } from "@/lib/theory/progress";
import { LessonBadge } from "./theory-progress";
import { useTheoryProgress, type TheoryIdentity } from "./use-theory-progress";
import styles from "./theory-catalog.module.css";

const Marks = createContext<TheoryMarks | null>(null);
const studiedLabel = (n: number) => n === 1 ? "1 studiata" : `${n} studiate`;
type Folder = Extract<TheoryNode, { kind: "folder" }>;
type LessonLink = Extract<TheoryNode, { kind: "lesson" }>;
const countLabel = (n: number) => `${n} ${n === 1 ? "lezione" : "lezioni"}`;
const fold = (text: string) => text.toLocaleLowerCase("it-IT").normalize("NFD").replace(/\p{M}/gu, "").replace(/[’‘]/g, "'");
const desktopQuery = "(min-width: 53rem)";
const desktop = () => window.matchMedia?.(desktopQuery).matches ?? false;
const serverMode = () => null;
function observeWidth(notify: () => void) {
  const media = window.matchMedia?.(desktopQuery);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

const topicIcons = new Map(Object.entries({
  "Costruzione delle frasi": "M3 5h8v5H3zM15 5h6v5h-6zM3 14h5v5H3zM12 14h9v5h-9z",
  "Lessico": "M4 19V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0 0 4h13M18 18v4M8 14l3.5-8 3.5 8M9 12h5",
  "Nomi e aggettivi": "M2 5h10M7 5v14M4 19h6M13 11h9M17.5 11v8M15 19h5",
  "Preposizioni": "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
  "Pronomi": "M15 20v-1.6a4.4 4.4 0 0 0-4.4-4.4H6.4A4.4 4.4 0 0 0 2 18.4V20M12 7.3a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3.5 3.5 0 0 1 0 6.7M18 14a4.5 4.5 0 0 1 4 4.5V20",
  "Tempi e modi verbali": "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0M12 6v6l4 2.5",
  "Verbi": "M15.5 5.5l3 3M5 16l-1 5 5-1L21 8a2.1 2.1 0 0 0 0-3l-2-2a2.1 2.1 0 0 0-3 0L5 16ZM13 21h8"
}));
const paths = {
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  page: "M6 2.5h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-17a1 1 0 0 1 1-1ZM13.5 3v5h5M8.5 12h7M8.5 16h5",
  next: "m9 5 7 7-7 7",
  down: "m5 9 7 7 7-7",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5",
  filter: "M3 5h18M6 12h12M9 19h6",
  clear: "M6 6l12 12M6 18 18 6",
};

function Icon({ path, size = 24 }: { path: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>;
}

function TopicLabel({ title, count, studied }: { title: string; count: number; studied: number | null }) {
  return <>
    <span className={styles.icon}><Icon path={topicIcons.get(title) ?? paths.book} size={26} /></span>
    <span className={styles.name}>{title}</span>
    <span className={styles.count} aria-hidden="true">{studied === null ? count : `${studied}/${count}`}</span>
  </>;
}

function LessonRow({ lesson, query = "" }: { lesson: LessonLink; query?: string }) {
  const id = useId();
  const marks = useContext(Marks);
  const title = lesson.title.normalize("NFC");
  const index = query ? fold(title).indexOf(query) : -1;
  return <Link href={`/teoria/${lesson.slug}`} className={styles.lesson} aria-label={title} aria-describedby={marks ? id : undefined}>
    <Icon path={paths.page} />
    <span>{index < 0 ? title : <>{title.slice(0, index)}<mark>{title.slice(index, index + query.length)}</mark>{title.slice(index + query.length)}</>}</span>
    {marks && <LessonBadge id={id} state={lessonState(marks, lesson.slug)} />}
    <Icon path={paths.next} size={22} />
  </Link>;
}

// Keep direct lessons and all folder depths. Search never needs the Markdown body.
function indexLessons(nodes: TheoryNode[], parents: string[] = []) {
  const rows: { lesson: LessonLink; path: string; text: string }[] = [];
  for (const node of nodes) {
    if (node.kind === "folder") rows.push(...indexLessons(node.children, [...parents, node.title]));
    else rows.push({ lesson: node, path: parents.join(" · "), text: fold([...parents, node.title].join(" ")) });
  }
  return rows;
}

function LessonList({ nodes }: { nodes: TheoryNode[] }) {
  return nodes.map(node => node.kind === "folder"
    ? <Subtopic key={node.id} folder={node} />
    : <LessonRow key={`lesson:${node.slug}`} lesson={node} />);
}

function Subtopic({ folder }: { folder: Folder }) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  return <div className={styles.subtopic}>
    <h3><button type="button" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {folder.title}<Icon path={paths.down} size={20} />
    </button></h3>
    <div id={id} hidden={!expanded}><LessonList nodes={folder.children} /></div>
  </div>;
}

function Topic({ folder, count, studied, active, wide }: { folder: Folder; count: number; studied: number | null; active: boolean; wide: boolean | null }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <section className={styles.topic} data-active={active}>
    <h2 className={styles.toggle} hidden={wide === true}>
      <button type="button" aria-expanded={open} aria-controls={id} aria-describedby={id + "-count"} onClick={() => setOpen(!open)}>
        <TopicLabel title={folder.title} count={count} studied={studied} /><Icon path={paths.down} />
      </button>
    </h2>
    <span className="sr-only" id={id + "-count"}>{countLabel(count)}{studied !== null && `, ${studiedLabel(studied)}`}</span>
    <div className={styles.content} id={id} data-open={open} hidden={wide === null ? false : wide ? !active : !open}>
      <div className={styles.panelTitle} hidden={wide === false}>
        <h2>{folder.title}</h2><span>{countLabel(count)}{studied !== null && ` · ${studiedLabel(studied)}`}</span>
      </div>
      <LessonList nodes={folder.children} />
    </div>
  </section>;
}

export function TheoryNavigation({ nodes, identity }: { nodes: TheoryNode[]; identity: TheoryIdentity }) {
  const { marks, ready, warning } = useTheoryProgress(identity);
  const [review, setReview] = useState(false);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const wide = useSyncExternalStore<boolean | null>(observeWidth, desktop, serverMode);
  const [search, setSearch] = useState("");
  const query = fold(search.trim());
  const { folders, root, rows } = useMemo(() => ({
    folders: nodes.filter(node => node.kind === "folder").map(folder => ({
      folder, items: indexLessons(folder.children),
    })),
    root: nodes.filter(node => node.kind === "lesson"),
    rows: indexLessons(nodes),
  }), [nodes]);
  const studied = (row: typeof rows[number]) => !!lessonState(marks, row.lesson.slug);
  const completed = rows.filter(studied).length;
  const topics = folders.map(({ folder, items }) => ({ folder, count: items.length, studied: ready ? items.filter(studied).length : null }));
  const reviewRows = rows.filter(row => needsReview(lessonState(marks, row.lesson.slug)));
  const [selected, setSelected] = useState("pronomi");
  const active = topics.find(({ folder }) => folder.id === selected) ?? topics[0];
  const terms = query.split(/\s+/);
  const filtering = !!query || (ready && review);
  const matches = (ready && review ? reviewRows : rows).filter(row => terms.every(term => row.text.includes(term)));
  const resultCount = matches.length === 1 ? "1 risultato" : `${matches.length} risultati`;
  function clearSearch() {
    setSearch("");
    input.current?.focus();
  }

  return <Marks.Provider value={ready ? marks : null}>
    <div className={styles.toolbar}>
      <div className={styles.title}>
        <h1>{theoryIt.title}</h1>
        <span>{topics.length > 0 && `${topics.length} ${topics.length === 1 ? "argomento" : "argomenti"} · `}{countLabel(rows.length)}</span>
      </div>
      <div className={styles.search}>
        <Icon path={paths.search} />
        <input ref={input} type="search" value={search} onChange={event => setSearch(event.target.value)}
          aria-label="Cerca una lezione o un argomento" placeholder="Cerca una lezione o un argomento"
          onKeyDown={event => { if (event.key === "Escape" && search) { event.preventDefault(); clearSearch(); } }} />
        {search && <button type="button" aria-label="Cancella ricerca" onClick={clearSearch}><Icon path={paths.clear} size={20} /></button>}
      </div>
    </div>
    <div className={styles.progressBar}>
      <span>{ready ? `${countLabel(completed)} ${completed === 1 ? "studiata" : "studiate"} su ${rows.length}` : warning || "Caricamento dei progressi…"}</span>
      <button type="button" aria-pressed={review} disabled={!ready && !review} onClick={() => setReview(!review)}>
        <Icon path={paths.filter} size={19} />{review ? "Tutte le lezioni" : ready ? `Ripasso (${reviewRows.length})` : "Ripasso"}
      </button>
    </div>
    {warning && ready && <p role="alert" className={styles.warning}>{warning}</p>}
    <p role="status" className="sr-only">{filtering ? resultCount : wide && active ? `${active.folder.title}, ${countLabel(active.count)}` : ""}</p>
    <nav aria-label="Lezioni di teoria">
      <div hidden={filtering}>
        {active && <div className={styles.catalog}>
          <div className={styles.sidebar} hidden={wide === false}>
            <h2>Argomenti</h2>
            {topics.map(({ folder, count, studied }) => <button key={folder.id} type="button" aria-pressed={folder.id === active.folder.id}
              aria-controls={id} aria-label={`${folder.title}, ${countLabel(count)}${studied === null ? "" : `, ${studiedLabel(studied)}`}`} onClick={() => setSelected(folder.id)}>
              <TopicLabel title={folder.title} count={count} studied={studied} />
            </button>)}
          </div>
          <div className={styles.topics} id={id}>
            {topics.map(({ folder, count, studied }) => <Topic key={folder.id} folder={folder} count={count} studied={studied} wide={wide} active={active.folder.id === folder.id} />)}
          </div>
        </div>}
        {root.length > 0 && <div className={styles.flat}><LessonList nodes={root} /></div>}
      </div>
      {filtering && <div className={styles.flat}>
        {matches.length ? <>
          <div className={styles.resultTitle}><h2>{ready && review ? "Lezioni da ripassare" : "Risultati della ricerca"}</h2><span>{resultCount}</span></div>
          {matches.map(({ lesson, path }, index) => <div key={lesson.slug}>
            {path && path !== matches[index - 1]?.path && <h3 className={styles.path}>{path}</h3>}
            <LessonRow lesson={lesson} query={query} />
          </div>)}
        </> : <div className={styles.empty}>
          {review && !query ? <><h2>Nessuna lezione da ripassare</h2>
            <p>Qui trovi le lezioni che hai segnato come «Da ripassare» o «Da consolidare».</p></> :
            <><h2>Nessuna lezione trovata</h2><p>Prova con un altro titolo o argomento.</p></>}
          <button type="button" onClick={() => { setReview(false); clearSearch(); }}>Mostra tutte le lezioni</button>
        </div>}
      </div>}
    </nav>
  </Marks.Provider>;
}
