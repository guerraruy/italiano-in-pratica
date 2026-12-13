"use client";

import { useRouter } from "next/navigation";
import {
  createContext, startTransition, useCallback, useContext, useLayoutEffect, useMemo, useState,
  useSyncExternalStore, useTransition, type ReactNode,
} from "react";
import { it } from "@/lib/strings/it";
import { PageLoading } from "./loading-indicator";

const NavigationTransition = createContext(startTransition);
type LoadingSource = { routeLabel?: string };
const PendingNavigation = createContext<((source: LoadingSource) => () => void) | null>(null);

/** Keep the transition owner mounted when a form or dialog navigates away. */
export function NavigationFeedback({ children }: { children: ReactNode }) {
  const [pending, navigate] = useTransition();
  const [sources, setSources] = useState<LoadingSource[]>([]);
  const register = useCallback((source: LoadingSource) => {
    setSources(current => [...current, source]);
    return () => setSources(current => current.filter(entry => entry !== source));
  }, []);
  const routeLabel = sources.findLast(source => source.routeLabel)?.routeLabel;
  return <NavigationTransition.Provider value={navigate}>
    <PendingNavigation.Provider value={register}>
      {children}
      <PageLoading label={pending || sources.length ? routeLabel ?? it.loading.title : undefined} />
    </PendingNavigation.Provider>
  </NavigationTransition.Provider>;
}

export function usePendingNavigation(pending: boolean, routeLabel?: string) {
  const register = useContext(PendingNavigation);
  useLayoutEffect(() => {
    if (pending) return register?.({ routeLabel });
  }, [pending, register, routeLabel]);
  return register !== null;
}

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

export function RouteLoading({ label = it.loading.title }: { label?: string }) {
  // Keep the streamed fallback visible before hydration. After hydration all
  // navigation sources share the same indicator, including during hand-offs.
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const hasProvider = usePendingNavigation(hydrated, label);
  return hydrated && hasProvider ? null : <PageLoading label={label} />;
}

export function useFeedbackRouter() {
  const router = useRouter();
  const navigate = useContext(NavigationTransition);
  return useMemo(() => ({
    push: (...args: Parameters<typeof router.push>) => navigate(() => router.push(...args)),
    replace: (...args: Parameters<typeof router.replace>) => navigate(() => router.replace(...args)),
    refresh: () => navigate(() => router.refresh()),
  }), [router, navigate]);
}
