"use client";

import Link, { useLinkStatus } from "next/link";
import { useLayoutEffect, type ComponentProps } from "react";
import { usePendingNavigation } from "./navigation-feedback";

type FeedbackProps = { onPending?: () => () => void };

function LinkFeedback({ onPending }: FeedbackProps) {
  // Next owns cancellation, prefetch hits, modified clicks and redirects.
  const { pending } = useLinkStatus();
  usePendingNavigation(pending && !onPending);
  useLayoutEffect(() => {
    if (pending) return onPending?.();
  }, [pending, onPending]);
  return null;
}

export default function PageLink({ children, onPending, ...props }: ComponentProps<typeof Link> & FeedbackProps) {
  return <Link {...props}>{children}<LinkFeedback onPending={onPending} /></Link>;
}
