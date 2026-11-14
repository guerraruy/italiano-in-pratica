import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readConjugationStudy, StudyError } from "@/lib/study/read-conjugations";
import { studyIt as t } from "@/lib/strings/study-it";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams;
    if (request.url.length > 8192 || [...params.keys()].some(key => !["verb", "tense"].includes(key)) || params.getAll("verb").length > 1) throw new StudyError(t.invalid, 400);
    const data = await readConjugationStudy(await createClient(), {
      ...(params.has("verb") ? { verb: params.get("verb") } : {}), tenses: params.getAll("tense"),
    });
    return NextResponse.json(data, { headers });
  } catch (error) {
    return NextResponse.json({ error: error instanceof StudyError ? error.message : t.unavailable }, {
      status: error instanceof StudyError ? error.status : 503, headers,
    });
  }
}
