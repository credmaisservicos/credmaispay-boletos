"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { runStoreConsultation } from "@/app/actions/bureau";
import { maskCnpj } from "@/lib/validation/cnpj";
import { maskCep, maskCpf } from "@/lib/ui/masks";
import { BUREAU_DESCRIPTIONS, BUREAU_GROUPS, bureauGroup, documentLabel, type BureauItem } from "@/lib/bureau/items";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** Store form: document (CPF or CNPJ), items grouped with the store price, LGPD confirmation, total. */
/** `bundles`: presets set by CredMaisPay ("Análise rápida", "Completa"); items that do not apply to the document are skipped. */
export function BureauConsultForm({ items, balanceCents, initialDocument = "", bundles = [] }: { items: (BureauItem & { store_cents: number })[]; balanceCents: number; initialDocument?: string; bundles?: { name: string; items: string[] }[] }) {
  const [document, setDocument] = useState(initialDocument);
  const [cep, setCep] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const raw = document.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const type = raw.length > 11 || /[A-Z]/.test(raw) ? "cnpj" : "cpf";
  const usable = items.filter((item) => item.documents.includes(type));
  const selected = usable.filter((item) => chosen.includes(item.code));
  const total = selected.reduce((sum, item) => sum + item.store_cents, 0);
  const needsCep = selected.some((item) => item.requires_cep);

  return <form action={runStoreConsultation} className="grid gap-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="form-field"><label htmlFor="bureau-document">CPF ou CNPJ</label>
        <input id="bureau-document" name="document" required inputMode={type === "cpf" ? "numeric" : "text"} placeholder="000.000.000-00" value={document} maxLength={18}
          onChange={(event) => { const value = event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ""); setDocument(value.length > 11 || /[A-Z]/.test(value) ? maskCnpj(value) : maskCpf(value)); }} />
      </div>
      {needsCep && <div className="form-field"><label htmlFor="bureau-cep">CEP do consultado</label><input id="bureau-cep" name="cep" required inputMode="numeric" placeholder="00000-000" value={cep} onChange={(event) => setCep(maskCep(event.target.value))} /></div>}
    </div>
    {bundles.some((bundle) => bundle.items.some((code) => usable.some((item) => item.code === code))) && <div className="bureau-bundles" role="group" aria-label="Pacotes prontos">
      {bundles.map((bundle) => {
        const codes = bundle.items.filter((code) => usable.some((item) => item.code === code));
        if (!codes.length) return null;
        const price = usable.filter((item) => codes.includes(item.code)).reduce((sum, item) => sum + item.store_cents, 0);
        const active = codes.length === chosen.length && codes.every((code) => chosen.includes(code));
        return <button key={bundle.name} type="button" className={`filter-chip${active ? " is-active" : ""}`} aria-pressed={active} onClick={() => setChosen(codes)}><strong>{bundle.name}</strong> · {codes.length} item(ns) · {money(price)}</button>;
      })}
    </div>}
    <fieldset className="grid gap-3"><legend className="font-bold text-[13px]">O que consultar ({type.toUpperCase()})</legend>
      {BUREAU_GROUPS.map((group) => {
        const groupItems = usable.filter((item) => bureauGroup(item.code) === group);
        if (!groupItems.length) return null;
        return <div key={group}><p className="eyebrow !mb-1">{group}</p><div className="grid gap-1.5 sm:grid-cols-2">
          {groupItems.map((item) => <label key={item.code} className="cancel-confirm !items-start">
            <input type="checkbox" name="items" value={item.code} checked={chosen.includes(item.code)}
              onChange={(event) => setChosen((current) => event.target.checked ? [...current, item.code] : current.filter((code) => code !== item.code))} />
            <span><strong>{item.name}</strong> · {money(item.store_cents)}<br /><small className="text-muted">{BUREAU_DESCRIPTIONS[item.code] ?? ""} {documentLabel(item.documents)}{item.requires_cep ? " · precisa do CEP" : ""}</small></span>
          </label>)}
        </div></div>;
      })}
    </fieldset>
    <label className="cancel-confirm !items-start"><input type="checkbox" name="fresh" />
      <span>Fazer consulta nova. Sem marcar, se este documento já foi consultado nos últimos dias, o resultado guardado aparece na hora (com a data dele).</span></label>
    <label className="cancel-confirm !items-start"><input type="checkbox" name="consent" required />
      <span>Tenho autorização do consultado ou finalidade legítima (análise de crédito / prevenção à fraude) — LGPD.</span></label>
    {selected.length > 0 && <dl className="bureau-total" aria-live="polite">
      <div><dt>Total desta consulta</dt><dd>{money(total)}</dd></div>
      <div><dt>Saldo agora</dt><dd>{money(balanceCents)}</dd></div>
      <div><dt>Saldo depois</dt><dd className={total > balanceCents ? "text-[var(--bad)]" : ""}>{total > balanceCents ? "insuficiente" : money(balanceCents - total)}</dd></div>
    </dl>}
    <div className="inline-actions">
      <button className="button-primary" type="submit" disabled={!selected.length || total > balanceCents}><Search size={14} /> Consultar · {money(total)}</button>
      <small className={total > balanceCents ? "font-bold text-[var(--bad)]" : "text-muted"}>Saldo: {money(balanceCents)}{total > balanceCents ? " · saldo insuficiente, recarregue" : ""}</small>
    </div>
  </form>;
}
