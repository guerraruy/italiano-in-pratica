import Link from "next/link";
import type { ReactNode } from "react";
import { it } from "@/lib/strings/it";
import { adminIt } from "@/lib/strings/admin-it";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#contenuto" className="skip-link">{it.skipToContent}</a>
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-8 gap-y-2 px-5 py-4 sm:px-8">
          <Link href="/" className="brand-link inline-flex min-h-11 items-center text-lg font-bold tracking-tight text-emerald-900">
            {it.name}
          </Link>
          <nav aria-label={it.navigation}>
            <Link href="/" className="nav-link inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-stone-700">
              {it.home}
            </Link>
            <Link href="/catalogo" className="nav-link inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-stone-700">{it.catalog.navigation}</Link>
            <Link href="/admin" prefetch={false} className="nav-link inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-stone-700">{adminIt.title}</Link>
          </nav>
        </div>
      </header>
      <main id="contenuto" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-5 py-12 sm:px-8 sm:py-20">
        {children}
      </main>
      <footer className="border-t border-stone-200 px-5 py-6 text-center text-sm text-stone-600">
        <p>{it.name} · {it.tagline}</p>
      </footer>
    </div>
  );
}
