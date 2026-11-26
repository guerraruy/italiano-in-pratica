export async function recoveryMail(email: string) {
  if (!email.endsWith("@example.invalid")) throw Error("Only disposable mail recipients allowed");
  for (let attempt = 0; attempt < 40; attempt++) {
    const list = await (await fetch("http://127.0.0.1:55424/api/v1/messages")).json();
    for (const m of list.messages ?? []) {
      if (!m.To?.some((to: { Address: string }) => to.Address === email) || m.Subject !== "Recupera la password — Italiano in Pratica") continue;
      const mail = await (await fetch(`http://127.0.0.1:55424/api/v1/message/${m.ID}`)).json();
      const url = String(mail.HTML).replaceAll("&amp;", "&").match(/http:\/\/127\.0\.0\.1:3100\/auth\/recupera\?token_hash=[A-Za-z0-9_-]+&type=recovery/)?.[0];
      if (!url) throw Error("Italian recovery callback missing from disposable mail");
      return url;
    }
    await new Promise(r => setTimeout(r, 100));
  }
  throw Error("Disposable recovery mail missing");
}
