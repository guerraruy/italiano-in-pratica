import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentAccount, AuthorizationError } from "@/lib/auth/authorization";
import { authError, authHeaders, readAuthBody, validAuthOrigin } from "@/lib/auth/http";
import { RequestInputError, inputErrorResponse } from "@/lib/abuse/body";
import { guardAbuse } from "@/lib/abuse/limits";
import { canSync, studyOwner } from "@/lib/study/identity";
import { createGradingClient } from "@/lib/supabase/grading";
import { theoryRouteExists } from "@/lib/theory/lessons";
import { isLessonState, validMarks, validTheorySlug, type LessonState } from "@/lib/theory/progress";

const state = z.custom<LessonState>(isLessonState).nullable();
const change = z.strictObject({ slug: z.string().refine(validTheorySlug), expected: state, state });
const failed = "Impossibile aggiornare i progressi della teoria.";

async function progress(request: NextRequest, write: boolean) {
  try {
    if (request.nextUrl.search || (write && !validAuthOrigin(request))) return authError("Richiesta non valida.", 400);
    const account = await getCurrentAccount();
    if (!account || !canSync(account)) return authError("Accesso non consentito.", account ? 403 : 401);
    if (request.headers.get("x-study-owner") !== studyOwner(account.user.id)) {
      return authError("Account cambiato. Ricarica la pagina.", 409);
    }
    const limited = await guardAbuse(request, "study", account.user.id);
    if (limited) return limited;
    let input;
    if (write) {
      const parsed = change.safeParse(JSON.parse(await readAuthBody(request, "application/json", 1024)));
      if (!parsed.success) return authError("Dati non validi.", 400);
      if (!await theoryRouteExists(parsed.data.slug)) return authError("Lezione non trovata.", 404);
      input = parsed.data;
    }
    const { data, error } = await createGradingClient().rpc("theory_progress", {
      target: account.user.id, lesson: input?.slug ?? null,
      expected: input?.expected ?? null, replacement: input?.state ?? null,
    });
    if (error || !validMarks(data)) return authError(failed, error?.code === "40001" ? 409 : error?.code === "42501" ? 403 : 503);
    return NextResponse.json(data, { headers: authHeaders });
  } catch (error) {
    if (error instanceof RequestInputError) return inputErrorResponse(error);
    return authError(failed, error instanceof AuthorizationError ? error.status : error instanceof SyntaxError ? 400 : 503);
  }
}

export function GET(request: NextRequest) { return progress(request, false); }
export function POST(request: NextRequest) { return progress(request, true); }
