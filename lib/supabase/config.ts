// Browser-safe configuration only. Read lazily so the shell builds without a DB.
export function getSupabasePublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("Configurazione del servizio non disponibile.");
  return { url, key };
}
