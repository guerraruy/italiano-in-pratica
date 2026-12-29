import Link from "@/components/page-link";
import { AccountMenu } from "./account-menu";
import styles from "./app-shell.module.css";
import { NavigationLink } from "@/components/navigation-link";
import type { ReactNode } from "react";
import { it } from "@/lib/strings/it";
import { adminIt } from "@/lib/strings/admin-it";
import { studyIt } from "@/lib/strings/study-it";
import { theoryIt } from "@/lib/strings/theory-it";

export function AppShell({ children, accountNavigation }: { children: ReactNode; accountNavigation?: ReactNode }) {
  const [first, ...rest] = it.name.split(" ");
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#contenuto" className="skip-link">{it.skipToContent}</a>
      <header className={styles.header}>
        <div className={styles.bar}>
          <Link href="/" aria-label={it.name} className={styles.brand}>
            <svg className={styles.mark} aria-hidden="true" viewBox="0 0 46 46">
              <path fill="#163787" d="M1 10Q13 8 23 14Q33 8 45 10V38Q32 37 23 42Q14 37 1 38Z" />
              <path fill="#3068e7" d="M4 5Q15 5 23 11Q31 5 42 5V34Q31 34 23 39Q15 34 4 34Z" />
              <path fill="none" stroke="#fff" strokeWidth="1.8" d="M23 11v28M9 15q5 .4 9 2.8M9 21q5 .4 9 2.8" />
              <path fill="#009767" d="M29 5h3v17l-3 2z" />
              <path fill="#fff" d="M32 5h3v17l-1.5-1-1.5 1z" />
              <path fill="#eb4352" d="M35 5h3v19l-3-2z" />
            </svg>
            <span>{first} <span className={styles.accent}>{rest.join(" ")}</span></span>
          </Link>
          <nav aria-label={it.navigation} className={styles.nav}>
            <div className={styles.primary}>
              <NavigationLink href="/teoria">{theoryIt.title}</NavigationLink>
              <NavigationLink href="/studia/coniugazioni" aria-label={studyIt.title}>
                <span className={styles.full}>{studyIt.title}</span>
                <span className={styles.short}>{it.conjugations}</span>
              </NavigationLink>
              <NavigationLink href="/esercizi">{it.exercises}</NavigationLink>
            </div>
            <AccountMenu>
              {accountNavigation ?? <NavigationLink href="/admin" prefetch={false}>{adminIt.title}</NavigationLink>}
            </AccountMenu>
          </nav>
        </div>
      </header>
      <main id="contenuto" tabIndex={-1} className="mx-auto w-full max-w-5xl flex-1 px-5 py-12 sm:px-8 sm:py-20">
        {children}
      </main>
      <footer className="border-t border-stone-200 px-5 py-6 text-center text-sm text-stone-600">
        <p>{it.name} · {it.tagline}</p>
        <Link href="/privacy" className="inline-flex min-h-11 items-center rounded-lg px-3 underline">Informativa sulla privacy</Link>
      </footer>
    </div>
  );
}
