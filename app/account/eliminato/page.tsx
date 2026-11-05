import { ErasureCompletion } from "@/components/erasure-completion";
import { cookies } from "next/headers";
import { ERASURE_COOKIE, readReceipt } from "@/lib/privacy/receipt";
import { createGradingClient } from "@/lib/supabase/grading";
export const metadata = { title: "Verifica dell’eliminazione", robots: { index: false, follow: false } };
export default async function ErasedPage() {
  let completed = false;
  try {
    const receipt = readReceipt((await cookies()).get(ERASURE_COOKIE)?.value);
    if (receipt) {
      const { data, error } = await createGradingClient().rpc("account_erasure_state", { target: receipt.userId, request_id: receipt.requestId });
      completed = !error && data === "completed";
    }
  } catch { /* A direct GET never assumes successful erasure. */ }
  return <ErasureCompletion completed={completed} />;
}
