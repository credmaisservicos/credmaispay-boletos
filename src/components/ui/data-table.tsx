import type { ReactNode } from "react";

export function TableScroll({ label, className, children }: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return <div className={`table-scroll min-w-0 max-w-full overflow-x-auto${className ? ` ${className}` : ""}`} role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

export function DataTable({ caption, className, scrollClassName, children }: {
  caption: string;
  className: string;
  scrollClassName?: string;
  children: ReactNode;
}) {
  return <TableScroll label={caption} className={scrollClassName}>
    <table className={className}>
      <caption className="screen-reader-only">{caption}</caption>
      {children}
    </table>
  </TableScroll>;
}
