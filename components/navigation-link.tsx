"use client";

import Link from "@/components/page-link";
import { usePathname } from "next/navigation";
import type { ComponentProps } from "react";

export function NavigationLink({ href, ...props }: ComponentProps<typeof Link> & { href: string }) {
  const pathname = usePathname();
  const active = href === "/"
    ? pathname === "/" || pathname.startsWith("/catalogo")
    : pathname === href || pathname.startsWith(`${href}/`);
  return <Link {...props} href={href} aria-current={active ? "page" : undefined}
    className="nav-link inline-flex min-h-11 items-center rounded-lg px-3 font-medium text-stone-700" />;
}
