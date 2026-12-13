/** The surrounding status message or button supplies the accessible name. */
export function Spinner() {
  return <span className="loading-ring" aria-hidden="true" />;
}

export function PageLoading({ label }: { label?: string }) {
  return <>
    <span role="status" aria-live="polite" aria-atomic="true" className="sr-only">{label}</span>
    {label && <div aria-hidden="true"
      className="page-loading pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-white/55 p-4">
      <div className="flex items-center rounded-xl border border-primary-border bg-white px-5 py-4 font-semibold text-primary-ink shadow-md">
        <Spinner />
        <span>{label}</span>
      </div>
    </div>}
  </>;
}
