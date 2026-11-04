"use client";
import { abuseIt } from "@/lib/strings/abuse-it";
import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { importIt as t } from "@/lib/strings/import-it";
import { adminIt } from "@/lib/strings/admin-it";

type Issue = { path: string; message: string };
class ImportFeedback extends Error {}
export function AdminImport() {
  const router = useRouter();
  const locked = useRef(false);
  const [source, setSource] = useState("paste");
  const [pending, setPending] = useState(false);
  const [issues, setIssues] = useState<Issue[]>([]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (locked.current) return;
    locked.current = true;
    setPending(true); setIssues([]);
    const form = new FormData(event.currentTarget);
    try {
      const file = form.get("file");
      if (source === "file" && (!(file instanceof File) || !file.size)) throw new ImportFeedback(t.invalid);
      if (source === "file" && (file as File).size > 2097152) throw new ImportFeedback(t.tooLarge);
      const raw = source === "file" ? file as File : String(form.get("json") ?? "");
      const response = await fetch("/api/admin/import", { method: "POST", headers: {
        "Content-Type": "application/json", "X-Import-Action": String(form.get("action")), "X-Import-Source": source,
      }, body: raw });
      const result = await response.json();
      if (response.status === 201 && typeof result.id === "string" && /^[a-f0-9-]{36}$/.test(result.id)) {
        router.push(`/admin/bozze/${result.id}`); return;
      }
      if (response.status === 429) throw new ImportFeedback(abuseIt.limited);
      if (response.status === 401 || response.status === 403) throw new ImportFeedback(response.status === 401 ? adminIt.expired : adminIt.denied);
      if ([400, 409, 413, 422].includes(response.status) && Array.isArray(result.errors)) setIssues(result.errors);
      else throw new ImportFeedback(t.unavailable);
    } catch (error) { setIssues([{ path: "$", message: error instanceof ImportFeedback ? error.message : t.unavailable }]); }
    finally { locked.current = false; setPending(false); }
  }
  const control = "min-h-12 w-full min-w-0 rounded-lg border border-stone-500 bg-white p-3";
  return <form onSubmit={submit} className="space-y-6" aria-busy={pending}>
    <p>{t.introduction}</p>
    <div className="space-y-2"><label htmlFor="import-action" className="block font-semibold">{t.action}</label>
      <select id="import-action" name="action" required defaultValue="" disabled={pending} className={control} aria-describedby="action-hint">
        <option value="" disabled>{t.choose}</option><option value="new-edition">{t.newEdition}</option><option value="draft-revision">{t.revision}</option>
      </select><p id="action-hint">{t.actionHint}</p></div>
    <div className="space-y-2"><label htmlFor="import-source" className="block font-semibold">{t.source}</label>
      <select id="import-source" value={source} onChange={(e) => setSource(e.target.value)} disabled={pending} className={control}>
        <option value="paste">{t.paste}</option><option value="file">{t.file}</option>
      </select></div>
    {source === "paste" ? <div className="space-y-2"><label htmlFor="import-json" className="block font-semibold">{t.json}</label>
      <textarea id="import-json" name="json" required rows={12} disabled={pending} className={control} spellCheck={false} /></div>
      : <div className="space-y-2"><label htmlFor="import-file" className="block font-semibold">{t.upload}</label>
        <input id="import-file" name="file" type="file" accept=".json,application/json" required disabled={pending} className={`${control} overflow-hidden`} /></div>}
    {issues.length > 0 && <div role="alert" className="space-y-2 rounded-xl border border-red-700 p-4"><ul className="space-y-2">
      {issues.map((issue, i) => <li key={i} className="break-words"><code>{issue.path}</code>: {issue.message}</li>)}
    </ul></div>}
    <button type="submit" className="action-primary" disabled={pending}>{pending ? t.saving : t.save}</button>
  </form>;
}
