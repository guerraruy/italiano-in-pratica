import { NextRequest, NextResponse } from "next/server";
import { getCurrentAccount, AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders, readAuthBody, validAuthOrigin } from "@/lib/auth/http";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { accountProgress, actionSchema } from "@/lib/study/account-progress";
import { canSync, studyOwner } from "@/lib/study/identity";
import { StudyError } from "@/lib/study/read-conjugations";

async function progress(request: NextRequest, write: boolean) {
  try {
    if (request.nextUrl.search || (write && !validAuthOrigin(request))) return authError("Richiesta non valida.", 400);
    const account = await getCurrentAccount();
    if (!account || !canSync(account)) return authError("Accesso non consentito.", account ? 403 : 401);
    const owner = request.headers.get("x-study-owner");
    if (owner !== null && owner !== studyOwner(account.user.id)) return authError("Account cambiato. Ricarica la pagina.", 409);
    const limited = await guardAbuse(request, "study", account.user.id);
    if (limited) return limited;
    let input;
    if (write) {
      const body = await readAuthBody(request, "application/json", 2 * 1024 * 1024);
      const parsed = actionSchema.safeParse(JSON.parse(body));
      if (!parsed.success) return authError("Dati non validi.", 400);
      input = parsed.data;
    }
    return NextResponse.json(await accountProgress(account, input), { headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    const status = error instanceof StudyError || error instanceof AuthorizationError ? error.status : error instanceof SyntaxError ? 400 : 503;
    return authError("Impossibile aggiornare le statistiche.", status);
  }
}
export function GET(request: NextRequest) { return progress(request, false); }
export function POST(request: NextRequest) { return progress(request, true); }
