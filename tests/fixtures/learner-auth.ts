import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import type { Page, Request } from "@playwright/test";
import { openAdminAuthFixture } from "./admin-auth";

export function emailCallbackPost(link: string) {
  const url = new URL(link);
  const fields = new URLSearchParams(url.hash.slice(1));
  const token = fields.get("token_hash");
  if (url.origin !== "http://127.0.0.1:3100" || url.search || !token) throw new Error("Expected a disposable fragment callback.");
  url.hash = "";
  return new NextRequest(url, { method: "POST", headers: { origin: url.origin, host: url.host }, body: new URLSearchParams({ token_hash: token }) });
}

export function observeEmailCallback(page: Page, link: string) {
  const callback = new URL(link);
  const token = new URLSearchParams(callback.hash.slice(1)).get("token_hash");
  if (!token) throw new Error("Expected a disposable callback token.");
  const requests: { method: string; cleanUrl: boolean; tokenInHeaders: boolean; tokenInBody: boolean }[] = [];
  const observe = (request: Request) => {
    if (new URL(request.url()).pathname !== callback.pathname) return;
    requests.push({
      method: request.method(),
      cleanUrl: request.url() === callback.origin + callback.pathname,
      tokenInHeaders: JSON.stringify(request.headers()).includes(token),
      tokenInBody: new URLSearchParams(request.postData() ?? "").get("token_hash") === token,
    });
  };
  page.on("request", observe);
  return () => { page.off("request", observe); return requests; };
}

export async function openLearnerAuthFixture() {
  const fixture = await openAdminAuthFixture();
  const prefix = `learner-${randomUUID()}`;
  const emails: string[] = [];
  return {
    ...fixture,
    credentials() {
      const email = `${prefix}-${emails.length}@example.invalid`;
      emails.push(email);
      return { email, password: `A-${randomUUID()}`, confirmation: "" };
    },
    async confirmation(email: string) {
      if (!emails.includes(email)) throw new Error("Only this fixture's synthetic email is allowed.");
      // Mailpit is confined to the disposable project's explicit loopback port.
      for (let attempt = 0; attempt < 30; attempt++) {
        const list = await (await fetch("http://127.0.0.1:55424/api/v1/messages")).json();
        const message = list.messages?.find((item: { To: { Address: string }[] }) => item.To.some(to => to.Address === email));
        if (message) {
          const body = await (await fetch(`http://127.0.0.1:55424/api/v1/message/${message.ID}`)).json();
          const link = String(body.HTML).replaceAll("&amp;", "&").match(/http:\/\/127\.0\.0\.1:3100\/auth\/conferma#token_hash=[A-Za-z0-9_-]+&type=email/)?.[0];
          if (!link) throw new Error("Italian confirmation template or fixed callback missing.");
          return { link, subject: body.Subject as string, html: body.HTML as string };
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error("Local captured confirmation missing.");
    },
    async close() {
      for (const email of emails) {
        const row = (await fixture.db.query("select id from auth.users where email=$1", [email])).rows[0];
        if (row) fixture.trackIdentity(row.id);
      }
      await fixture.close();
    },
  };
}
