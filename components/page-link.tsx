"use client";

import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { usePendingNavigation } from "./navigation-feedback";

function LinkFeedback() {
  // Next owns cancellation, prefetch hits, modified clicks and redirects.
  const { pending } = useLinkStatus();
  usePendingNavigation(pending);
  return null;
}

export default function PageLink({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link {...props}>{children}<LinkFeedback /></Link>;
}
