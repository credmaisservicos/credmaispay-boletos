"use client";

import type { ReactNode } from "react";
import { selectUnit } from "@/app/actions/units";
import { TAB_UNIT_KEY } from "@/lib/store/active-unit.mjs";

/** Enters a unit: this tab remembers it before the server action, so the new page is not sent back to the old unit. */
export function UnitSelectButton({ unitId, className, children, disabled = false }: { unitId: string; className?: string; children: ReactNode; disabled?: boolean }) {
  return <form action={selectUnit} onSubmit={() => { try { window.sessionStorage.setItem(TAB_UNIT_KEY, unitId); } catch { /* storage blocked */ } }}>
    <input type="hidden" name="unit_id" value={unitId} />
    <button className={className} type="submit" disabled={disabled}>{children}</button>
  </form>;
}
