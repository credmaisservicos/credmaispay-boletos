"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { selectUnit, selectUnitForNavigation } from "@/app/actions/units";
import { TAB_UNIT_KEY } from "@/lib/store/active-unit.mjs";

export type UnitDestination =
  | "financeiro" | "caixa" | "recebimentos" | "revisao" | "mensalidade"
  | "solicitacao" | "ficha" | "balcao" | "pos-venda" | "pos-venda-balcao";

export function UnitSelectButton({ unitId, className, children, disabled = false, destination, day, recordId, caseId }: { unitId: string; className?: string; children: ReactNode; disabled?: boolean; destination?: UnitDestination; day?: string; recordId?: string | null; caseId?: string }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setError("");
    startTransition(async () => {
      try {
        const selection = await selectUnitForNavigation(data);
        if (!selection.unitId && selection.href !== "/entrar") {
          setError("Você não tem acesso a essa unidade.");
          return;
        }
        if (selection.unitId) {
          try { window.sessionStorage.setItem(TAB_UNIT_KEY, selection.unitId); } catch { /* storage blocked */ }
          document.documentElement.dataset.unitSwitchConfirmed = "";
        }
        // A fresh document uses the checked cookie and avoids forwarding the old tab's header.
        window.location.assign(selection.href);
      } catch {
        delete document.documentElement.dataset.unitSwitchConfirmed;
        setError("Não foi possível abrir a unidade. Tente novamente.");
      }
    });
  }
  return <form action={selectUnit} data-unit-switch onSubmit={submit}>
    <input type="hidden" name="unit_id" value={unitId} />
    {destination && <input type="hidden" name="destination" value={destination} />}
    {day && <input type="hidden" name="day" value={day} />}
    {recordId && <input type="hidden" name="record_id" value={recordId} />}
    {caseId && <input type="hidden" name="case_id" value={caseId} />}
    <button className={className} type="submit" disabled={disabled || pending}>{children}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
