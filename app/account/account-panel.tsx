import { AdminSession } from "@/components/admin-session";
import Link from "@/components/page-link";
import { accountIt as t } from "@/lib/strings/account-it";
import { adminIt } from "@/lib/strings/admin-it";
import { historyIt } from "@/lib/strings/history-it";
import { privacyIt } from "@/lib/strings/privacy-it";

const icons = {
  user: <><circle cx="12" cy="8" r="4"/><path d="M4.5 21v-1a7.5 5.5 0 0 1 15 0v1"/></>,
  exit: <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5m5-13 5 5-5 5M8 12h12"/></>,
  ok: <><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></>,
  wait: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  stop: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3v.2"/></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  book: <><path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"/></>,
  arrow: <><path d="m9 6 6 6-6 6"/></>,
  shield: <><path d="M12 2c2.6 2 5.6 3.2 9 4 0 8-2 12-9 16C5 18 3 14 3 6c3.4-.8 6.4-2 9-4Z"/><path d="m8 12 3 3 5-6"/></>,
  trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></>,
  history: <><path d="M3 12a9 9 0 1 0 2-6l-2 3M3 3v6h6m3-2v5l4 2"/></>,
  progress: <><path d="M4 20V4m0 16h17M8 16v-3m5 3V9m5 7V5"/></>,
};

function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return <svg aria-hidden="true" className="shrink-0" width={size} height={size} viewBox="0 0 24 24"
    fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    {icons[name]}
  </svg>;
}

export function AccountHeader() {
  return <div className="flex flex-wrap items-center justify-between gap-3">
    <h1 className="text-[26px] leading-tight font-bold tracking-tight text-primary-ink sm:text-[32px]">{t.account}</h1>
    <AdminSession logout destination="/account/accedi" logoutIcon={<Icon name="exit" />} />
  </div>;
}

type State = keyof typeof t.status | "unverified";

function AccountStatus({ state }: { state: State }) {
  const approved = state === "approved";
  const stopped = state === "suspended" || state === "rejected";
  const tone = approved ? "bg-emerald-100 text-emerald-900" : stopped ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-900";
  return <p role="status" className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-bold sm:text-[15px] ${tone}`}>
    <Icon name={approved ? "ok" : stopped ? "stop" : "wait"} size={18} />
    {approved ? t.status.approved : t.overview[state]}
  </p>;
}

function Action({ href, icon, title, description, primary = false }: {
  href: string; icon: keyof typeof icons; title: string; description: string; primary?: boolean;
}) {
  const id = "account-" + icon;
  return <Link href={href} prefetch={href === "/catalogo" ? undefined : false}
    aria-labelledby={id} aria-describedby={id + "-detail"}
    className="flex min-h-11 items-center gap-3 rounded-xl px-2.5 py-4 text-slate-800 hover:bg-primary-soft focus-visible:bg-primary-soft sm:gap-4 sm:px-3 sm:py-5">
    <span className={`grid size-10 shrink-0 place-items-center rounded-xl sm:size-12 ${primary ? "bg-primary text-white" : "bg-primary-soft text-primary-ink"}`}>
      <Icon name={icon} size={23} />
    </span>
    <span className="min-w-0 flex-1">
      <span id={id} className={`block text-[17px] leading-snug font-bold sm:text-lg ${primary ? "text-primary-ink" : ""}`}>{title}</span>
      <span id={id + "-detail"} className="mt-0.5 block text-base leading-snug text-slate-600">{description}</span>
    </span>
    <Icon name="arrow" size={18} />
  </Link>;
}

export function PracticeLink({ primary = true }: { primary?: boolean }) {
  return <Action primary={primary} href="/catalogo" icon="book" title={t.practice} description={t.overview.catalog} />;
}

export function AccountPanel({ role, state, maskedEmail }: {
  role: "student" | "admin"; state: State; maskedEmail?: { local: string; domain: string };
}) {
  const student = role === "student";
  return <div className="text-slate-900">
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-2xl border-b border-slate-200 bg-linear-to-r from-primary-soft to-slate-50 p-4 sm:px-7 sm:py-6">
        <div className="flex min-w-0 items-center gap-3 sm:gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-full border border-blue-100 bg-white text-primary-ink sm:size-15">
            <Icon name="user" size={28} />
          </span>
          <div className="min-w-0">
            <h2 className="text-xl font-bold">{t.overview[role]}</h2>
            {maskedEmail && <p className="mt-0.5 text-base wrap-anywhere text-slate-600">
              <bdi>{maskedEmail.local}<wbr />@{maskedEmail.domain}</bdi>
            </p>}
          </div>
        </div>
        <AccountStatus state={state} />
      </div>
      {state !== "approved" && <p className="mx-4 mt-4 rounded-lg bg-stone-100 p-4 sm:mx-7">
        {state === "unverified" ? t.unverified : t.status[state]}
      </p>}
      <div className="divide-y divide-slate-200 px-1.5 py-1 sm:px-4">
        {!student && <Action primary href="/admin" icon="grid" title={adminIt.title} description={t.overview.management} />}
        <PracticeLink primary={student} />
        {student && state === "approved" && <>
          <Action href="/account/attivita" icon="history" title={historyIt.activity} description={t.overview.history} />
          <Action href="/account/progressi" icon="progress" title={historyIt.progress} description={t.overview.progress} />
        </>}
      </div>
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4">
      <Link href="/privacy" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-slate-600 hover:underline">
        <Icon name="shield" />{privacyIt.title}
      </Link>
      {student && <Link href="/account/elimina" prefetch={false}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-red-800 hover:underline">
        <Icon name="trash" />{privacyIt.erase}
      </Link>}
    </div>
  </div>;
}
