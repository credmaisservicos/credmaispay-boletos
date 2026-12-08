"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowLeftRight, Check } from "lucide-react";
import { UnitSelectButton } from "@/components/store/unit-select-button";

export type SwitcherUnit = { id: string; name: string; place: string; active: boolean };

/** Top bar: current unit and the other units of the same account, one click away (no new login). */
export function UnitSwitcher({ units, currentId, networkAdmin = false }: { units: SwitcherUnit[]; currentId: string; networkAdmin?: boolean }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const current = units.find((unit) => unit.id === currentId);
  useEffect(() => {
    const close = (event: Event) => { if (ref.current?.open && event.target instanceof Node && !ref.current.contains(event.target)) ref.current.open = false; };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && ref.current?.open) { ref.current.open = false; ref.current.querySelector("summary")?.focus(); } };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", close); document.removeEventListener("keydown", escape); };
  }, []);
  return <details className="unit-switcher" ref={ref}>
    <summary aria-label={`Unidade atual: ${current?.name ?? "—"}. Trocar de unidade`}><ArrowLeftRight size={15} aria-hidden /><span>{current?.name ?? "Unidade"}</span></summary>
    <div className="unit-switcher-menu" role="group" aria-label="Suas unidades">
      {units.map((unit) => unit.id === currentId
        ? <p key={unit.id} className="unit-option is-current" aria-current="true"><Check size={14} aria-hidden /><span><strong>{unit.name}</strong><small>{unit.place}</small></span></p>
        : <UnitSelectButton key={unit.id} unitId={unit.id} className="unit-option" disabled={!unit.active}><span><strong>{unit.name}</strong><small>{unit.active ? unit.place : "Unidade inativa"}</small></span></UnitSelectButton>)}
      <Link href={networkAdmin ? "/unidades/equipe" : "/unidades"} className="unit-all">{networkAdmin ? "Administração das lojas" : "Minhas unidades"}</Link>
    </div>
  </details>;
}
