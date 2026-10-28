"use client";

import "./globals.css";
import { AppShell } from "@/components/app-shell";
import { ErrorState } from "@/components/error-state";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="it">
      <body className="bg-stone-50 font-sans text-stone-900 antialiased">
        <AppShell><ErrorState reset={reset} /></AppShell>
      </body>
    </html>
  );
}
