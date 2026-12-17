"use client";

import { useState } from "react";
import { pullOperatorConsultation } from "@/app/actions/bureau";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** Item choice for the analysis pull, with the estimated provider cost (saved results are free) in the confirmation. */
export function OperatorPullForm({ applicationId, back, requestNonce, items, defaults, savedSets = [] }: { applicationId: string; back: "analise" | "detalhe"; requestNonce: string; items: { code: string; name: string; price_cents: number }[]; defaults: string[]; savedSets?: string[][] }) {
  const [chosen, setChosen] = useState(defaults.filter((code) => items.some((item) => item.code === code)));
  const [fresh, setFresh] = useState(false);
  const freeItems = savedSets.flat();
  // Same rule as private.bureau_reuse_source: one saved consultation must cover every chosen item.
  const allSaved = !fresh && chosen.length > 0 && savedSets.some((set) => chosen.every((code) => set.includes(code)));
  const cost = allSaved ? 0 : items.filter((item) => chosen.includes(item.code)).reduce((sum, item) => sum + item.price_cents, 0);
  return <form action={pullOperatorConsultation} className="grid gap-2">
    <input type="hidden" name="application_id" value={applicationId} />
    <input type="hidden" name="back" value={back} />
    <input type="hidden" name="request_nonce" value={requestNonce} />
    <div className="grid gap-1 sm:grid-cols-2">{items.map((item) => <label key={item.code} className="cancel-confirm">
      <input type="checkbox" name="items" value={item.code} checked={chosen.includes(item.code)}
        onChange={(event) => setChosen((current) => event.target.checked ? [...current, item.code] : current.filter((code) => code !== item.code))} />
      <span>{item.name} <small className="text-muted">{freeItems.includes(item.code) ? "guardado · grátis" : money(item.price_cents)}</small></span>
    </label>)}</div>
    <details className="cancel-details"><summary className="disclosure-button">Puxar consulta</summary>
      <div className="boleto-form">
        <p className="form-microcopy !m-0">Custo estimado no provedor: <strong>{money(cost)}</strong>{allSaved ? " (usa o resultado guardado)" : ", pago pela CredCompras"}. Usa o CPF do cliente desta solicitação.</p>
        <label className="cancel-confirm"><input type="checkbox" required /> Confirmo a consulta para análise de crédito.</label>
        <label className="cancel-confirm"><input type="checkbox" name="fresh" checked={fresh} onChange={(event) => setFresh(event.target.checked)} /> Consulta nova (sem usar resultado guardado)</label>
        <button className="button-primary !min-h-9" type="submit" disabled={!chosen.length}>Puxar consulta · {money(cost)}</button>
      </div>
    </details>
  </form>;
}
