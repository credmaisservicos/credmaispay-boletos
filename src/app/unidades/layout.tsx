import type { ReactNode } from "react";
import "@/styles/units.css";

/** Outside the store layout on purpose: it must open before a unit is chosen. Each page checks the role itself. */
export default function UnitsLayout({ children }: { children: ReactNode }) {
  return <div className="units-page">{children}</div>;
}
