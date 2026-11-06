"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof Link>, "prefetch">;

/** Detail lists should not compete with the page's primary navigation for prefetch bandwidth. */
export function IntentLink({ onMouseEnter, onFocus, onTouchStart, ...props }: Props) {
  const [ready, setReady] = useState(false);
  return <Link {...props} prefetch={ready ? null : false}
    onMouseEnter={(event) => { onMouseEnter?.(event); if (!event.defaultPrevented) setReady(true); }}
    onFocus={(event) => { onFocus?.(event); if (!event.defaultPrevented) setReady(true); }}
    onTouchStart={(event) => { onTouchStart?.(event); if (!event.defaultPrevented) setReady(true); }} />;
}
