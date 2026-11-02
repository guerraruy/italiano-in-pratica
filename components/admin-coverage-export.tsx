"use client";
import { useEffect, useRef, useState } from "react";
import { coverageIt as t } from "@/lib/strings/coverage-it";
import { adminIt } from "@/lib/strings/admin-it";

export function AdminCoverageExport({ id, category }: { id: string; category: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  if (category !== "conjugation") return null;
  async function download() {
    if (lock.current) return;
    lock.current = true; setPending(true); setError("");
    try {
      // Inspect HTTP errors before handing anything to the browser downloader.
      const response = await fetch(`/api/admin/editions/${id}/coverage`, {
        credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        setError(response.status === 401 ? adminIt.expired : response.status === 403 ? adminIt.denied
          : response.status === 409 ? t.conflict : response.status === 422 ? t.unsupported : t.unavailable);
        return;
      }
      const filename = /^attachment; filename="(copertura-[a-f0-9-]+-r[1-9][0-9]*-(?:bozza|pubblicata)\.json)"$/.exec(response.headers.get("Content-Disposition") ?? "")?.[1];
      if (!filename || response.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") throw new Error();
      const body = await response.text();
      const manifest = JSON.parse(body);
      if (manifest.format !== "italiano-in-pratica/conjugation-coverage" || manifest.formatVersion !== 1
        || manifest.group?.id !== id || !manifest.sourceRevision?.id) throw new Error();
      // Preserve the server's exact JSON bytes and attachment name.
      const url = URL.createObjectURL(new Blob([body], { type: "application/json; charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = filename;
      document.body.append(link); link.click(); link.remove();
      // Let the browser consume the object URL before releasing it.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setError(t.unavailable); }
    finally { lock.current = false; setPending(false); }
  }
  return <div className="space-y-3">
    <button type="button" onClick={() => void download()} disabled={pending} className="action-secondary">{t.export}</button>
    {pending && <p role="status">{t.downloading}</p>}
    {error && <p ref={alert} role="alert" tabIndex={-1}>{error}</p>}
    <p>{t.exportHint}</p>
  </div>;
}
