import { ConjugationStudy } from "@/components/conjugation-study";
import { studyIt as t } from "@/lib/strings/study-it";

export const metadata = { title: t.title, description: t.intro };
export default function ConjugationStudyPage() {
  return <ConjugationStudy />;
}
