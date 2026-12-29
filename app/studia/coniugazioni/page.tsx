import { progressIdentity } from "@/lib/study/identity";
import { ConjugationStudy } from "@/components/conjugation-study";
import { studyIt as t } from "@/lib/strings/study-it";

export const metadata = { title: t.title, description: t.intro };
export default async function ConjugationStudyPage() {
  const { source, owner } = await progressIdentity();
  return <ConjugationStudy key={owner ?? source} source={source} owner={owner} />;
}
