import { getCurrentAccount } from "@/lib/auth/authorization";
import { canSync, studyOwner } from "@/lib/study/account-progress";
import { ConjugationStudy } from "@/components/conjugation-study";
import { studyIt as t } from "@/lib/strings/study-it";

export const metadata = { title: t.title, description: t.intro };
export default async function ConjugationStudyPage() {
  const account = await getCurrentAccount().catch(() => undefined);
  const source = account === null ? "guest" : account && canSync(account) ? "account" : "session";
  const owner = source === "account" && account ? studyOwner(account.user.id) : undefined;
  return <ConjugationStudy key={owner ?? source} source={source} owner={owner} />;
}
