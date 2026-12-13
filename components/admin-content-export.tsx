"use client";
import { Spinner } from "@/components/loading-indicator";
import { useEffect, useRef, useState } from "react";
import { contentExportIt as t } from "@/lib/strings/content-export-it";
import { adminIt } from "@/lib/strings/admin-it";

export function AdminContentExport() {
  const [pending, setPending] = useState(false), [error, setError] = useState(""), [success, setSuccess] = useState(false);
  const lock = useRef(false), alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) alert.current?.focus(); }, [error]);
  async function download() {
    if (lock.current) return;
    lock.current = true; setPending(true); setError(""); setSuccess(false);
    try {
      const response = await fetch("/api/admin/content-export", { credentials: "same-origin", cache: "no-store", redirect: "error", headers: { Accept: "application/zip" } });
      if (!response.ok) {
        setError(response.status === 401 ? adminIt.expired : response.status === 403 ? adminIt.denied : response.status === 409 ? t.conflict : response.status === 413 ? t.limit : t.unavailable);
        return;
      }
      const filename = "italiano-in-pratica-contenuti-pubblicati.zip";
      if (response.headers.get("Content-Type") !== "application/zip" || response.headers.get("Content-Disposition") !== `attachment; filename="${filename}"`) throw new Error();
      const bytes = await response.arrayBuffer();
      if (bytes.byteLength < 22 || new DataView(bytes).getUint32(0, true) !== 0x04034b50) throw new Error();
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const link = document.createElement("a"); link.href = url; link.download = filename;
      document.body.append(link); link.click(); link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000); setSuccess(true);
    } catch { setError(t.unavailable); }
    finally { lock.current = false; setPending(false); }
  }
  return <section aria-label={t.title} className="space-y-3">
    <button type="button" onClick={() => void download()} disabled={pending} className="action-secondary">{pending && <Spinner />}{t.title}</button>
    <p>{t.hint}</p>
    {pending && <p role="status">{t.pending}</p>}
    {success && <p role="status">{t.success}</p>}
    {error && <p ref={alert} role="alert" tabIndex={-1}>{error}</p>}
  </section>;
}
