import { randomUUID } from "node:crypto";
import { openAdminAuthFixture } from "./admin-auth";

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
          const link = String(body.HTML).replaceAll("&amp;", "&").match(/http:\/\/127\.0\.0\.1:3100\/auth\/conferma\?token_hash=[A-Za-z0-9_-]+&type=email/)?.[0];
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
