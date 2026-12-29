'use client';
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from "@/components/page-link";
import { SubtopicSetup } from './subtopic-setup';
import { Practice } from './practice';
import type { AttemptFilters } from '@/lib/attempts/public-attempt';
import type { Preparation } from '@/lib/question-storage/retrieval';
import { defaultAttemptSize, type AttemptSize } from '@/lib/quiz/attempt-size';
import { practiceIt } from '@/lib/strings/practice-it';
import { categoryLabel } from '@/lib/catalog/catalog';
const labels: Record<string, string> = { verb: 'Verbi', tense: 'Tempi verbali', polarity: 'Forma dell’imperativo', category: 'Tipi di pronome', subtopic: 'Sottoargomenti' };
function InventoryControl({ editionId, dimension, values, onChange }: {
    editionId: string;
    dimension: string;
    values?: string[];
    onChange: (values: string[] | undefined) => void;
}) {
    const id = useId();
    const [prefix, setPrefix] = useState('');
    const [page, setPage] = useState<{
        values: string[];
        nextCursor: string | null;
    }>({ values: [], nextCursor: null });
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(true);
    const generation = useRef(0);
    useEffect(() => {
        const controller = new AbortController();
        generation.current++;
        const params = new URLSearchParams({ editionId, dimension, prefix });
        fetch(`/api/practice/inventory?${params}`, { signal: controller.signal, cache: 'no-store' }).then(async (r) => { if (!r.ok)
            throw Error(); return r.json(); }).then(data => { if (!controller.signal.aborted)
            setPage(data); }).catch(() => { if (!controller.signal.aborted)
            setError('Impossibile caricare i valori. Riprova.'); }).finally(() => { if (!controller.signal.aborted)
            setBusy(false); });
        return () => controller.abort();
    }, [editionId, dimension, prefix]);
    return <fieldset className="min-w-0 rounded-lg border border-stone-300 p-3"><legend className="font-semibold">{labels[dimension]}</legend>
    <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={values === undefined} onChange={e => onChange(e.target.checked ? undefined : [])}/>Tutti</label>
    <label htmlFor={id}>Cerca per inizio</label><input id={id} type="search" maxLength={120} value={prefix} onChange={e => { generation.current++; setPrefix(e.target.value); setPage({ values: [], nextCursor: null }); setBusy(true); setError(''); }} className="min-h-11 w-full rounded border border-stone-500 px-2 text-base"/>
    {values !== undefined && <div className="mt-2 max-h-60 overflow-y-auto">{page.values.map(value => <label key={value} className="flex min-h-11 items-center gap-2 break-all"><input type="checkbox" checked={values.includes(value)} onChange={e => onChange(e.target.checked ? [...values, value] : values.filter(v => v !== value))}/>{value === '__unassigned' ? 'Senza sottoargomento' : value === 'affirmative' ? 'Affermativo' : value === 'negative' ? 'Negativo' : categoryLabel(value)}</label>)}</div>}
    {page.nextCursor && values !== undefined && <button type="button" className="action-secondary mt-2" disabled={busy} onClick={async () => { const currentGeneration = generation.current; setBusy(true); setError(''); try {
        const r = await fetch(`/api/practice/inventory?${new URLSearchParams({ editionId, dimension, prefix, cursor: page.nextCursor! })}`, { cache: 'no-store' });
        if (!r.ok)
            throw Error();
        const data = await r.json();
        if (currentGeneration !== generation.current)
            return;
        setPage(current => ({ values: [...new Set([...current.values, ...data.values])], nextCursor: data.nextCursor }));
    }
    catch {
        if (currentGeneration === generation.current)
            setError('Impossibile caricare altri valori.');
    }
    finally {
        if (currentGeneration === generation.current)
            setBusy(false);
    } }}>Altri valori</button>}
    <p role="status">{busy && <Spinner />}{busy ? 'Caricamento…' : values !== undefined ? `${values.length} valori selezionati` : ''}</p>{error && <p role="alert">{error}</p>}
  </fieldset>;
}
export function SelectivePractice({ editionId, selective, categoryHref, studyLinks, children }: {
    editionId: string;
    subject?: unknown;
    selective?: {
        category: string;
        subtopicRevision?: string;
        simpleRevision?: string;
    };
    categoryHref?: string;
    studyLinks?: ReactNode;
    children?: ReactNode;
}) {
    const topicRevision = selective?.subtopicRevision;
    const setupRevision = topicRevision ?? selective?.simpleRevision;
    const initialized = useRef(!!setupRevision);
    const [filters, setFilters] = useState<AttemptFilters>({});
    const [size, setSize] = useState<AttemptSize>(setupRevision ? 24 : 'all');
    const [preparation, setPrepared] = useState<{ filters: AttemptFilters; size: AttemptSize; data: Preparation } | null>(null);
    const prepared = preparation?.filters === filters && preparation.size === size ? preparation.data : null;
    const [error, setError] = useState('');
    const [started, setStarted] = useState(false);
    const [starting, setStarting] = useState(false);
    const [reload, setReload] = useState(0);
    const empty = !!topicRevision && filters.subtopic?.length === 0;
    useEffect(() => {
        if (empty) return;
        const controller = new AbortController();
        async function load() { try {
            const r = await fetch('/api/practice/prepare', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ editionId, filters, attemptSize: size }), signal: controller.signal });
            const data = await r.json();
            if (!r.ok) {
                if (!setupRevision && r.status === 400 && size !== 'all') {
                    if (!controller.signal.aborted)
                        setSize('all');
                    return;
                }
                throw Error(data.error);
            }
            if (!controller.signal.aborted) {
                if (!initialized.current) {
                    initialized.current = true;
                    const defaultSize = defaultAttemptSize(data.availableSizes);
                    if (defaultSize !== size) {
                        setSize(defaultSize);
                        return;
                    }
                }
                if (setupRevision && data.publicationToken !== setupRevision) {
                    setError(practiceIt.subtopics.publicationChanged);
                    return;
                }
                setPrepared({ filters, size, data });
            }
        }
        catch {
            if (!controller.signal.aborted)
                setError(selective?.simpleRevision ? 'Impossibile preparare il test. Riprova.' : 'Controlla i filtri selezionati e riprova.');
        } }
        void load();
        return () => controller.abort();
    }, [editionId, filters, size, reload, empty, setupRevision, selective?.simpleRevision]);
    if (setupRevision) {
        const clear = () => { setPrepared(null); setError(''); };
        return <div className={!topicRevision && !started ? 'mx-auto -mt-7 max-w-4xl sm:-mt-10' : undefined}>
          {!started && <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3">
            <Link className="inline-flex min-h-11 items-center gap-2 font-semibold text-primary-ink hover:underline" href={categoryHref ?? '/esercizi'}>
              <span className="text-xl" aria-hidden="true">←</span> Torna ai gruppi
            </Link>
            {studyLinks}
          </div>}
          {children}
          {started && studyLinks}
          <SubtopicSetup editionId={editionId} revision={topicRevision} selected={filters.subtopic}
            onChange={values => { clear(); setFilters(values ? { subtopic: values } : {}); }}
            size={size} onSize={value => { clear(); setSize(value); }}
            busy={starting} started={started} prepared={prepared}
            error={error} onRetry={() => {
              clear(); setReload(n => n + 1);
            }}>
            {prepared ? <Practice key={JSON.stringify([filters, size])} editionId={editionId} subject={null} inlineStart
              prepared={{ filters, count: prepared.selectedCount, size, revision: prepared.publicationToken }}
              categoryHref={categoryHref} onStarted={() => setStarted(true)} onStartBusyChange={setStarting} />
              : <button type="button" className="action-primary w-full sm:w-auto" disabled>{practiceIt.start}</button>}
          </SubtopicSetup>
        </div>;
    }
    const dimensions = prepared?.dimensions ?? (selective?.category === 'conjugation' ? ['verb', 'tense', 'polarity'] : selective?.category === 'pronouns' ? ['category'] : ['subtopic']);
    return <>{children}{!started && <><fieldset disabled={starting} className="mt-5 space-y-3"><legend className="sr-only">Filtri del test</legend>{dimensions.map(d => <InventoryControl key={d} editionId={editionId} dimension={d} values={filters[d as keyof AttemptFilters]} onChange={values => { setPrepared(null); setError(''); setFilters(current => { const next = { ...current }; if (values === undefined)
            delete next[d as keyof AttemptFilters];
        else
            Object.assign(next, { [d]: values }); return next; }); }}/>)}
    <label className="block">Numero di domande<select className="ml-2 min-h-11 rounded border border-stone-500 p-2 text-base" value={size} onChange={e => { setPrepared(null); setError(''); setSize(e.target.value === 'all' ? 'all' : Number(e.target.value) as AttemptSize); }}>{(prepared?.availableSizes ?? (['all'] as AttemptSize[])).map(s => <option key={s} value={s}>{s==='all'&&prepared?.independentSize?practiceIt.independentSize.all:practiceIt.attemptSize.labels[s]}</option>)}</select></label>
    {prepared && <div role="status"><p>Domande disponibili: {prepared.eligibleCount}.</p><p>{prepared.selectedCount} domande nel test.</p>{prepared.independentSize&&typeof size==='number'&&prepared.selectedCount<size&&<p>{practiceIt.independentSize.small}</p>}{prepared.independentSize&&prepared.selectedCount>100&&<p className="text-amber-900">{practiceIt.independentSize.large(prepared.selectedCount)}</p>}</div>}{error && <div><p role="alert">{error}</p><button type="button" className="action-secondary mt-2" onClick={()=>{setError('');setPrepared(null);setReload(n=>n+1);}}>Riprova</button></div>}{!prepared && !error && <p role="status"><Spinner />Preparazione…</p>}
  </fieldset></>}
  {prepared && <Practice key={JSON.stringify([filters, size])} editionId={editionId} subject={null} prepared={{ filters, count: prepared.selectedCount, size, revision: prepared.publicationToken }} categoryHref={categoryHref} onStarted={() => setStarted(true)} onStartBusyChange={setStarting}/>}</>;
}
