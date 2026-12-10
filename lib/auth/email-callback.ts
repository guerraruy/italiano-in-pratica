import "server-only";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { authHeaders, readAuthBody, validAuthOrigin } from "./http";

const callbacks = {
  email: {
    title: "Verifica la tua email",
    success: "/account?verifica=ok",
    failure: "/verifica-email?esito=errore",
  },
  recovery: {
    title: "Recupera la password",
    success: "/nuova-password",
    failure: "/password-dimenticata?esito=errore",
  },
} as const;
type CallbackType = keyof typeof callbacks;
const tokenPattern = /^[A-Za-z0-9_-]{32,256}$/;

export function emailCallbackResult(type: CallbackType, success: boolean) {
  return new NextResponse(null, { status: 303, headers: {
    ...authHeaders, "Referrer-Policy": "no-referrer",
    Location: callbacks[type][success ? "success" : "failure"],
  } });
}

export function emailCallbackPage(request: NextRequest, type: CallbackType) {
  // Previously issued query links can still arrive, but are never exchanged.
  if (request.nextUrl.search) return emailCallbackResult(type, false);
  const { title, failure } = callbacks[type];
  const script = `(() => {
    const fragment = new URLSearchParams(location.hash.slice(1));
    history.replaceState(null, "", location.pathname);
    const token = fragment.get("token_hash");
    if (fragment.size !== 2 || fragment.get("type") !== ${JSON.stringify(type)} || !${tokenPattern}.test(token ?? "")) {
      location.replace(${JSON.stringify(failure)});
      return;
    }
    const form = document.getElementById("callback");
    form.elements.namedItem("token_hash").value = token;
    form.requestSubmit();
  })();`;
  const scriptHash = createHash("sha256").update(script).digest("base64");
  return new NextResponse(`<!doctype html>
<html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} — Italiano in Pratica</title></head><body><main>
<h1>${title}</h1><p role="status">Apertura del collegamento in corso…</p>
<form id="callback" method="post" hidden><input type="hidden" name="token_hash"></form>
<noscript><p>Attiva JavaScript per aprire il collegamento. Poi riprova dal messaggio email.</p></noscript>
</main><script>${script}</script></body></html>`, { headers: {
    ...authHeaders, "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff",
    // The form needs its same-origin Origin header. The referrer policy never
    // sends a referrer off-site, and fragments are excluded from referrers.
    "Referrer-Policy": "same-origin",
    "Content-Security-Policy": `default-src 'none'; script-src 'sha256-${scriptHash}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  } });
}

export async function readEmailCallbackToken(request: NextRequest) {
  if (request.nextUrl.search || !validAuthOrigin(request)) return null;
  const fields = new URLSearchParams(await readAuthBody(request, "application/x-www-form-urlencoded", 1024));
  const token = fields.get("token_hash");
  return fields.size === 1 && token && tokenPattern.test(token) ? token : null;
}
