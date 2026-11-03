import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AccountNavigation } from "@/components/account-navigation";
import { AppShell } from "@/components/app-shell";
import { it } from "@/lib/strings/it";

export const metadata: Metadata = {
  title: it.name,
  description: it.description,
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const accountNavigation = await AccountNavigation();
  return (
    <html lang="it">
      <body className="min-h-dvh bg-stone-50 font-sans text-stone-900 antialiased">
        <AppShell accountNavigation={accountNavigation}>{children}</AppShell>
      </body>
    </html>
  );
}
