import type { ReactNode } from "react";

export function StatePanel({ title, description, children }: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <div className="max-w-2xl rounded-2xl border border-stone-200 bg-white p-6 sm:p-10">
      <h1 className="text-3xl font-semibold tracking-tight text-primary-ink sm:text-4xl">{title}</h1>
      <p className="mt-4 leading-relaxed text-stone-600">{description}</p>
      {children}
    </div>
  );
}
