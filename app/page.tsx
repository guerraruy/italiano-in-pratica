import { Catalog } from "@/components/catalog";
import { getCatalog } from "@/lib/catalog/queries";

export default async function HomePage() {
  return <Catalog quizzes={await getCatalog()} />;
}
