"use client";

import Link from "@/components/page-link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

const icons: Record<string, string> = {
  "/esercizi": "M14 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6 M10 11l8.5-8.5a1.8 1.8 0 0 1 2.6 2.6L12.5 14 9 15Z",
  "/studia/coniugazioni": "M5 8a8 8 0 0 1 13-2l2 2m0-5v5h-5M4 21v-5h5m-5 0 2 2a8 8 0 0 0 13-2",
  "/teoria": "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  "/admin": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  "/account": "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M4 21a8 7 0 0 1 16 0",
  "/account/accedi": "M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5M3 12h12m-5-5 5 5-5 5",
  "/registrati": "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M2 21a7 7 0 0 1 14 0m3-14v6m-3-3h6",
};

export function NavigationLink({ href, children, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const pathname = usePathname();
  const active = pathname === href || pathname.startsWith(`${href}/`)
    || (href === "/teoria" && pathname === "/")
    || (href === "/esercizi" && (pathname === "/catalogo" || pathname.startsWith("/catalogo/")));
  return <Link {...props} href={href} aria-current={active ? "page" : undefined}>
    {icons[href] && <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={icons[href]} />
    </svg>}
    {children}
  </Link>;
}
