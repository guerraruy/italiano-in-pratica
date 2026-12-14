import { Suspense, type ReactNode } from "react";
import { AdminSections } from "@/components/admin-sections";
import { requireAdmin } from "@/lib/auth/authorization";

export default async function AdminSectionsLayout({ children }: { children: ReactNode }) {
  try {
    await requireAdmin();
  } catch {
    // Each page owns its redirects and error messages as well as its data check.
    return children;
  }
  return <div className="-my-6 space-y-4 sm:-my-14">
    <AdminSections />
    {/* A persistent boundary keeps the previous section visible during transitions. */}
    <Suspense fallback={<p role="status" className="text-center text-slate-600">Caricamento della sezione in corso…</p>}>
      {children}
    </Suspense>
  </div>;
}
