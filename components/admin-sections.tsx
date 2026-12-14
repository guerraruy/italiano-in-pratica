"use client";

import { useCallback, useState } from "react";
import { Spinner } from "./loading-indicator";
import { usePathname } from "next/navigation";
import Link from "@/components/page-link";
import { adminIt } from "@/lib/strings/admin-it";
import { importIt } from "@/lib/strings/import-it";
import { AdminContentExport } from "./admin-content-export";
import { AdminDisclosure } from "./admin-disclosure";
import { AdminSession } from "./admin-session";

const sections = [
  { href: "/admin", label: adminIt.list, icon: "M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2" },
  { href: "/admin/categorie", label: "Categorie", icon: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" },
  { href: "/admin/studenti", label: "Studenti", icon: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m20 0v-2a4 4 0 0 0-3-4m-2-12a4 4 0 0 1 0 8m-4-4a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z" },
];

export function AdminSections() {
  const pathname = usePathname();
  const [pending, setPending] = useState(0);
  const register = useCallback(() => {
    setPending(count => count + 1);
    return () => setPending(count => count - 1);
  }, []);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-xl font-bold tracking-tight sm:text-3xl">{adminIt.title}</h1>
      <Link href="/admin/importa" className="action-primary gap-2 px-3 py-2 text-base sm:px-4">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 16V3m-6 6 6-6 6 6M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>
        </svg>
        {importIt.title}
      </Link>
    </div>
    <nav aria-label={adminIt.title} className="relative flex flex-wrap items-center justify-between gap-x-1 border-b border-slate-300 text-base font-semibold text-slate-600 sm:justify-start sm:gap-x-6">
      {sections.map(({ href, label, icon }) => <Link key={href} href={href} prefetch={false} onPending={register}
        aria-current={pathname === href ? "page" : undefined}
        className="-mb-px inline-flex min-h-12 min-w-11 items-center justify-center gap-2 border-y-[3px] border-transparent hover:text-primary-ink aria-[current=page]:border-b-primary aria-[current=page]:text-primary-ink">
        <svg aria-hidden="true" className="hidden shrink-0 sm:block" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d={icon}/>
        </svg>
        {label}
      </Link>)}
      <div className="sm:ml-auto">
        <AdminDisclosure global label="Altro">
          <AdminContentExport />
          <div className="border-t border-slate-200 pt-2"><AdminSession logout /></div>
        </AdminDisclosure>
      </div>
      <span aria-live="polite" className="pointer-events-none absolute top-full left-1/2 z-10 mt-1 -translate-x-1/2 text-primary-ink">
        {pending > 0 && <><Spinner /><span className="sr-only">Caricamento della sezione in corso</span></>}
      </span>
    </nav>
  </>;
}
