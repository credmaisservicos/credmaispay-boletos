import type { ReactNode } from "react";

export function DataTable({ caption, className, scrollClassName, children }: {
  caption: string;
  className: string;
  scrollClassName?: string;
  children: ReactNode;
}) {
  return <div className={`min-w-0 max-w-full overflow-x-auto print:overflow-visible${scrollClassName ? ` ${scrollClassName}` : ""}`} role="region" aria-label={caption} tabIndex={0}>
    <table className={className}>
      <caption className="screen-reader-only">{caption}</caption>
      {children}
    </table>
  </div>;
}
