import { progressIdentity } from "@/lib/study/identity";
import { TheoryCatalog } from "@/components/theory-catalog";
import { listLessons } from "@/lib/theory/lessons";
import { theoryIt } from "@/lib/strings/theory-it";

export const dynamic = "force-dynamic";
export const metadata = { title: theoryIt.title };
export default async function TheoryPage() {
  const [lessons, identity] = await Promise.all([listLessons(), progressIdentity()]);
  return <TheoryCatalog key={identity.owner ?? identity.source} lessons={lessons} identity={identity} />;
}
