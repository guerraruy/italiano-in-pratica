export type TheoryNode =
  | { kind: "lesson"; id: string; title: string; slug: string }
  | { kind: "folder"; id: string; title: string; children: TheoryNode[] };

export function buildTheoryNavigation(lessons: { slug: string; title: string; folders?: string[] }[]): TheoryNode[] {
  const root: TheoryNode[] = [];
  for (const lesson of lessons) {
    let children = root;
    const segments: string[] = [];
    for (const segment of lesson.folders ?? []) {
      segments.push(segment);
      const id = segments.join("/");
      let folder = children.find(node => node.kind === "folder" && node.id === id);
      if (!folder || folder.kind !== "folder") {
        const label = segment.replace(/[-_]+/g, " ");
        folder = { kind: "folder", id, title: label.charAt(0).toLocaleUpperCase("it-IT") + label.slice(1), children: [] };
        children.push(folder);
      }
      children = folder.children;
    }
    children.push({ kind: "lesson", id: lesson.slug, title: lesson.title, slug: lesson.slug });
  }
  function sort(nodes: TheoryNode[]) {
    nodes.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "folder" ? -1 : 1)
      || a.title.localeCompare(b.title, "it") || a.id.localeCompare(b.id, "it"));
    for (const node of nodes) if (node.kind === "folder") sort(node.children);
  }
  sort(root);
  return root;
}
