import { useEffect } from "react";
import { scalableImportsIt as t } from "@/lib/strings/scalable-imports-it";

export function useAdminUnsaved(unsaved: boolean, { busy = false, onDiscard, requestDiscard }: {
  busy?: boolean; onDiscard?: () => void; requestDiscard?: (resume: () => void) => void;
} = {}) {
  useEffect(() => {
    if (!unsaved) return;
    const unload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    const mayLeave = (resume: () => void) => {
      if (requestDiscard) {
        if (!busy) requestDiscard(resume);
        return false;
      }
      if (busy || !window.confirm(t.leave)) return false;
      onDiscard?.();
      return true;
    };
    const link = (event: MouseEvent) => {
      const target = (event.target as Element).closest?.("a[href]");
      if (!target || target.getAttribute("href")?.startsWith("#") || target.getAttribute("target") === "_blank" ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (mayLeave(() => (target as HTMLAnchorElement).click())) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const traverse = (event: NavigateEvent) => {
      if (event.navigationType !== "traverse" || !event.destination.sameDocument || !event.cancelable) return;
      const key = event.destination.key;
      event.preventDefault();
      if (!busy && key) requestDiscard?.(() => { void window.navigation.traverseTo(key); });
    };
    const navigation = requestDiscard ? window.navigation : undefined;
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", link, true);
    navigation?.addEventListener("navigate", traverse);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", link, true);
      navigation?.removeEventListener("navigate", traverse);
    };
  }, [busy, requestDiscard, onDiscard, unsaved]);
}
