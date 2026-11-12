import Link from "next/link";
import type { ReactNode } from "react";

/** Breadcrumb above a store page title: the parent screen is a link, the current part is plain text. */
export function StoreCrumb({ parent, href, children }: { parent: string; href: string; children: ReactNode }) {
  return <nav className="st-crumb" aria-label="Você está em">
    <ol><li><Link href={href}>{parent}</Link></li><li aria-current="page">{children}</li></ol>
  </nav>;
}
