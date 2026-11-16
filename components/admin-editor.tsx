"use client";
import { abuseIt } from "@/lib/strings/abuse-it";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { QuizImportV1, ImportedQuestion } from "@/lib/validation/import-schema";
import { conjugationParadigm } from "@/lib/quiz/conjugation-paradigm";
import { FILTER_KEYS, IMPERATIVE_POLARITIES, PRONOUN_VARIANTS } from "@/lib/quiz/metadata";
import { editorIt as t } from "@/lib/strings/editor-it";
import { adminIt } from "@/lib/strings/admin-it";

type Issue = { path: string; message: string };
const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3 text-base";
export function AdminEditor({ id, version, initial, itemSave, onDirty }: { id: string; version: string; initial: QuizImportV1;
  itemSave?: (question: ImportedQuestion) => Promise<Issue[] | undefined>; onDirty?: (dirty: boolean) => void }) {
  const router = useRouter();
  const [data, setData] = useState(initial);
  const [selected, setSelected] = useState(0);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [pending, setPending] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  const locked = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => { if (issues.length) feedback.current?.focus(); }, [issues]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", unload);
    return () => window.removeEventListener("beforeunload", unload);
  }, [dirty]);
  const change = (next: QuizImportV1) => { setData(next); setDirty(true); };
  const question = data.questions[selected];
  const update = (next: ImportedQuestion) => change({ ...data, questions: data.questions.map((q, i) => i === selected ? next : q) });
  const field = (path: string, label: string, value: string, onChange: (value: string) => void, multiline = false, readOnly = false) => {
    const errors = issues.filter((issue) => issue.path === path || issue.path.startsWith(`${path}[`));
    const props = { id: path, value, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value), className: control, readOnly,
      "aria-invalid": errors.length > 0, "aria-describedby": errors.length ? `${path}-error` : undefined };
    return <div className="space-y-2" key={path}><label htmlFor={path} className="block font-semibold">{label}</label>
      {multiline ? <textarea {...props} rows={3} spellCheck={false} /> : <input {...props} type="text" />}
      {errors.length > 0 && <p id={`${path}-error`} className="text-red-800">{errors.map((e) => e.message).join(" ")}</p>}</div>;
  };
  function add(type: ImportedQuestion["type"]) {
    const q = { id: `q-${crypto.randomUUID()}`, type, prompt: "", metadata: { ...question?.metadata },
      ...(type === "text-input" ? { acceptedAnswers: [""] } : { options: [{ id: "a", text: "" }, { id: "b", text: "" }], correctOptionId: "" }) } as ImportedQuestion;
    change({ ...data, questions: [...data.questions, q] }); setSelected(data.questions.length);
  }
  async function submit(e: FormEvent) {
    e.preventDefault(); if (locked.current) return;
    locked.current = true; setPending(true); setIssues([]);
    try {
      if (itemSave) {
        const errors = await itemSave(data.questions[0]);
        if (errors?.length) setIssues(errors); else setDirty(false);
        return;
      }
      const response = await fetch(`/api/admin/drafts/${id}`, { method: "PUT", headers: { "Content-Type": "application/json", "X-Draft-Version": version }, body: JSON.stringify(data) });
      const result = await response.json();
      if (response.status === 200 && result.success) { setDirty(false); router.push(`/admin/bozze/${id}`); router.refresh(); return; }
      if ([400, 409, 413, 422].includes(response.status) && Array.isArray(result.errors)) {
        setIssues(result.errors);
        const index = /^questions\[(\d+)\]/.exec(result.errors[0]?.path ?? "");
        if (index && data.questions[Number(index[1])]) setSelected(Number(index[1]));
      } else setIssues([{ path: "$", message: response.status === 429 ? abuseIt.limited : response.status === 401 ? adminIt.expired : response.status === 403 ? adminIt.denied : t.unavailable }]);
    } catch { setIssues([{ path: "$", message: t.unavailable }]); }
    finally { locked.current = false; setPending(false); }
  }
  const prefix = `questions[${selected}]`;
  return <form onSubmit={submit} className="space-y-6" aria-busy={pending}>
    <p>{t.introduction}</p>
    <fieldset disabled={pending} className="min-w-0 space-y-6">
      {!itemSave && <><div className="space-y-2"><label htmlFor="question-selection" className="block font-bold">{t.selection}</label>
        <select id="question-selection" className={control} aria-invalid={issues.some(issue => issue.path === "edition.settings.questionSelection")} aria-describedby="question-selection-help" value={data.edition.settings.questionSelection ?? "one-per-slot"}
          onChange={(e) => change({ ...data, edition: { ...data.edition, settings: { ...data.edition.settings, questionSelection: e.target.value as "one-per-slot" | "all-questions" } } })}>
          <option value="one-per-slot">{t.onePerSlot}</option><option value="all-questions">{t.allQuestions}</option>
        </select><p id="question-selection-help">{t.selectionHelp}</p></div>
      <div className="space-y-2"><label htmlFor="editor-question" className="block font-bold">{t.question}</label><select id="editor-question" className={control} value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
        {data.questions.map((q, i) => <option key={q.id} value={i}>{i + 1}. {q.id}</option>)}
      </select></div></>}
      {question && <section className="space-y-4 rounded-xl border border-stone-300 p-4" aria-label={`${t.question} ${selected + 1}`}>
        <h3 className="text-xl font-bold">{question.type === "text-input" ? t.text : t.choice}</h3>
        {field(`${prefix}.id`, t.identifier, question.id, () => {}, false, true)}
        {field(`${prefix}.prompt`, t.prompt, question.prompt, (prompt) => update({ ...question, prompt }), true)}
        {question.type === "text-input" ? field(`${prefix}.acceptedAnswers`, t.answers, question.acceptedAnswers.join("\n"), (value) => update({ ...question, acceptedAnswers: value.split("\n") }), true)
          : <div className="space-y-4">{question.options.map((option, i) => <div key={option.id} className="space-y-2">
            {field(`${prefix}.options[${i}].text`, `${t.option} ${option.id}`, option.text, (text) => update({ ...question, options: question.options.map((o, j) => i === j ? { ...o, text } : o) }))}
            <button type="button" className="action-secondary" onClick={() => update({ ...question, options: question.options.filter((_, j) => i !== j) })}>{t.removeOption} {option.id}</button>
          </div>)}
          <button type="button" className="action-secondary" onClick={() => update({ ...question, options: [...question.options, { id: `o-${crypto.randomUUID()}`, text: "" }] })}>{t.addOption}</button>
          <div className="space-y-2"><label htmlFor={`${prefix}.correctOptionId`} className="block font-semibold">{t.key}</label><select id={`${prefix}.correctOptionId`} className={control} value={question.correctOptionId} aria-invalid={issues.some((issue) => issue.path === `${prefix}.correctOptionId`)} aria-describedby={`${prefix}-key-error`} onChange={(e) => update({ ...question, correctOptionId: e.target.value })}>
            {!question.options.some((option) => option.id === question.correctOptionId) && <option value={question.correctOptionId}>{t.none}</option>}
            {question.options.map((option) => <option key={option.id} value={option.id}>{option.id}: {option.text}</option>)}
          </select><span id={`${prefix}-key-error`} className="block text-red-800">{issues.filter((issue) => issue.path === `${prefix}.correctOptionId`).map((issue) => issue.message).join(" ")}</span></div>
          </div>}
        {field(`${prefix}.explanation`, t.explanation, question.explanation ?? "", (value) => { const next = { ...question }; if (value === "") delete next.explanation; else next.explanation = value; update(next); }, true)}
        {FILTER_KEYS.map((key) => {
          if (key === "person" && question.metadata?.tense && conjugationParadigm(question.metadata.tense).id === "impersonal-single-form" && question.metadata.person === undefined) return null;
          const path = `${prefix}.metadata.${key}`;
          const value = question.metadata?.[key] ?? "";
          const updateMetadata = (value: string) => { const metadata = { ...question.metadata }; if (value === "") delete metadata[key]; else Object.assign(metadata, { [key]: value }); update({ ...question, metadata }); };
          if (key === "polarity" && question.metadata?.tense !== "imperativo" && question.metadata?.polarity === undefined) return null;
          if (key !== "person" && key !== "pronounVariant" && key !== "polarity") return field(path, t[key], value, updateMetadata);
          const options = key === "person" ? (conjugationParadigm(question.metadata?.tense ?? "").persons as readonly string[]).map((v) => [v, v]) : key === "polarity" ? IMPERATIVE_POLARITIES.map(v => [v, v === "affirmative" ? "Affermativo" : "Negativo"]) : Object.entries(PRONOUN_VARIANTS);
          return <div key={key} className="space-y-2"><label htmlFor={path} className="block font-semibold">{t[key]}</label><select id={path} className={control} value={value} onChange={(e) => updateMetadata(e.target.value)}><option value="">{t.none}</option>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></div>;
        })}
        {!itemSave && <button type="button" className="action-secondary" disabled={data.questions.length === 1} onClick={() => { change({ ...data, questions: data.questions.filter((_, i) => i !== selected) }); setSelected(Math.max(0, selected - 1)); }}>{t.remove}</button>}
      </section>}
      {!itemSave && <><div className="flex flex-col items-start gap-3"><button type="button" className="action-secondary" onClick={() => add("multiple-choice")}>{t.addChoice}</button><button type="button" className="action-secondary" onClick={() => add("text-input")}>{t.addText}</button></div>
      <section className="space-y-4"><h3 className="text-xl font-bold">{t.filters}</h3>
        {data.filters.map((filter, i) => {
          const updateFilter = (next: typeof filter) => change({ ...data, filters: data.filters.map((f, j) => i === j ? next : f) });
          return <fieldset key={i} className="min-w-0 space-y-3 rounded-xl border border-stone-300 p-4"><legend>{t.filter} {i + 1}</legend>
            <div className="space-y-2"><label htmlFor={`filters[${i}].key`}>{t.filter}</label><select id={`filters[${i}].key`} className={control} value={filter.key} onChange={(e) => updateFilter({ ...filter, key: e.target.value as typeof filter.key })}>{FILTER_KEYS.map((key) => <option key={key} value={key}>{t[key]}</option>)}</select></div>
            {field(`filters[${i}].label`, t.label, filter.label, (label) => updateFilter({ ...filter, label }))}
            {field(`filters[${i}].values`, t.values, filter.values.join("\n"), (values) => updateFilter({ ...filter, values: values.split("\n") }), true)}
            <button type="button" className="action-secondary" onClick={() => change({ ...data, filters: data.filters.filter((_, j) => i !== j) })}>{t.removeFilter}</button>
          </fieldset>;
        })}
        <button type="button" className="action-secondary" onClick={() => change({ ...data, filters: [...data.filters, { key: "category", label: t.category, values: [""] }] })}>{t.addFilter}</button>
      </section></>}
    </fieldset>
    {issues.length > 0 && <div ref={feedback} tabIndex={-1} role="alert" className="rounded-xl border border-red-700 p-4"><ul>{issues.map((issue, i) => <li key={i}><code>{issue.path}</code>: {issue.message}</li>)}</ul></div>}
    <button className="action-primary" type="submit" disabled={pending}>{pending ? t.saving : t.save}</button>
    <Link className="action-secondary" href={`/admin/bozze/${id}`} onClick={(e) => { if (dirty && !window.confirm(t.leave)) e.preventDefault(); }}>{t.back}</Link>
  </form>;
}
