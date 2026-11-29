"use client";

import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { selectUnit, selectUnitForNavigation } from "@/app/actions/units";
import { payoutNoticeLoginHref } from "@/lib/auth/payout-notice-target";
import { TAB_UNIT_KEY } from "@/lib/store/active-unit.mjs";

export type UnitDestination =
  | "financeiro" | "caixa" | "recebimentos" | "revisao" | "mensalidade" | "antecipacoes-enviadas"
  | "solicitacao" | "ficha" | "suporte" | "balcao" | "pos-venda" | "pos-venda-balcao";

export function UnitSelectButton({ unitId, className, children, disabled = false, destination, day, recordId, caseId, autoSubmit = false }: { unitId: string; className?: string; children: ReactNode; disabled?: boolean; destination?: UnitDestination; day?: string; recordId?: string | null; caseId?: string; autoSubmit?: boolean }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (!autoSubmit || disabled || opened.current || !form.current) return;
    opened.current = true;
    form.current.requestSubmit();
  }, [autoSubmit, disabled]);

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
        const loginFromNotice = !selection.unitId && selection.href === "/entrar" && destination === "antecipacoes-enviadas";
        window.location.assign(loginFromNotice ? payoutNoticeLoginHref(unitId) : selection.href);
      } catch {
        delete document.documentElement.dataset.unitSwitchConfirmed;
        setError("Não foi possível abrir a unidade. Tente novamente.");
      }
    });
  }
  return <form ref={form} action={selectUnit} data-unit-switch onSubmit={submit}>
    <input type="hidden" name="unit_id" value={unitId} />
    {destination && <input type="hidden" name="destination" value={destination} />}
    {day && <input type="hidden" name="day" value={day} />}
    {recordId && <input type="hidden" name="record_id" value={recordId} />}
    {caseId && <input type="hidden" name="case_id" value={caseId} />}
    <button className={className} type="submit" disabled={disabled || pending}>{autoSubmit && pending ? "Abrindo a unidade…" : children}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
  </form>;
}
