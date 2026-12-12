import { useEffect } from "react";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";

export function useAdminUnsaved(unsaved: boolean, { busy = false, onDiscard }: { busy?: boolean; onDiscard?: () => void } = {}) {
  useEffect(() => {
    if (!unsaved) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const link = (event: MouseEvent) => {
      const target = (event.target as Element).closest?.("a[href]");
      if (!target || target.getAttribute("href")?.startsWith("#") || target.getAttribute("target") === "_blank" ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!busy && window.confirm(t.leave)) {
        onDiscard?.();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", link, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", link, true); };
  }, [busy, onDiscard, unsaved]);
}
