import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center px-6 py-12 sm:px-10">
      <h1 className="text-3xl font-semibold">Pagina non trovata</h1>
      <p className="mt-4 text-stone-700">
        La pagina che cerchi non è disponibile.
      </p>
      <Link
        href="/"
        className="mt-6 inline-flex min-h-11 w-fit items-center rounded-lg bg-emerald-800 px-4 py-3 font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800"
      >
        Torna alla pagina iniziale
      </Link>
    </main>
  );
}
