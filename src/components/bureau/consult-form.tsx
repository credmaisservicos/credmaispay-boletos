"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { runOperatorFreeConsultation, runStoreConsultation } from "@/app/actions/bureau";
import { maskCnpj } from "@/lib/validation/cnpj";
import { maskCep, maskCpf } from "@/lib/ui/masks";
import { BUREAU_DESCRIPTIONS, BUREAU_GROUPS, bureauGroup, documentLabel, type BureauItem } from "@/lib/bureau/items";
import { PendingSubmit } from "@/components/pending-submit";
import "./consult-form.css";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

/** Store form: document (CPF or CNPJ), items grouped with the store price, LGPD confirmation, total. */
/** `bundles`: presets set by CredCompras ("Análise rápida", "Completa"); items that do not apply to the document are skipped. */
/** Store mode pays from the prepaid balance; operator mode (the owner) is paid by CredCompras and states the purpose (LGPD). */
export function BureauConsultForm({ items, balanceCents, requestNonce, initialDocument = "", bundles = [], preview = false, operator = false }: { items: (BureauItem & { store_cents: number })[]; balanceCents: number; requestNonce: string; initialDocument?: string; bundles?: { name: string; items: string[] }[]; preview?: boolean; operator?: boolean }) {
  const [document, setDocument] = useState(initialDocument);
  const [cep, setCep] = useState("");
  const [chosen, setChosen] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [purpose, setPurpose] = useState("");
  const raw = document.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const type = raw.length > 11 || /[A-Z]/.test(raw) ? "cnpj" : "cpf";
  const usable = items.filter((item) => item.documents.includes(type));
  const selected = usable.filter((item) => chosen.includes(item.code));
  const total = selected.reduce((sum, item) => sum + item.store_cents, 0);
  const short = !operator && total > balanceCents;
  const needsCep = selected.some((item) => item.requires_cep);
  const documentReady = type === "cpf" ? raw.length === 11 : raw.length === 14;
  const cepReady = !needsCep || cep.replace(/\D/g, "").length === 8;
  const purposeReady = !operator || Boolean(purpose);
  const steps = [
    { label: "Documento", done: documentReady },
    { label: "Itens", done: selected.length > 0 },
    { label: "Revisão", done: consent && cepReady },
  ];
  const currentStep = steps.findIndex((step) => !step.done);

  return <form action={operator ? runOperatorFreeConsultation : runStoreConsultation} className="bureau-consult-form">
    <input type="hidden" name="request_nonce" value={requestNonce} />
    {preview && <p className="info-banner" role="status">Demonstração: escolha itens para ver a estimativa. Consultas e cobranças estão desativadas.</p>}
    {!operator && <ol className="bureau-steps" aria-label="Etapas da consulta">{steps.map((step, index) => <li key={step.label} className={step.done ? "is-done" : undefined} aria-current={index === currentStep ? "step" : undefined}><span aria-hidden>{index + 1}</span>{step.label}{step.done && <span className="screen-reader-only"> (concluída)</span>}</li>)}</ol>}
    <div className="bureau-layout"><div className="bureau-main">
    <div className="task-fields">
      <div className="form-field"><label htmlFor="bureau-document">CPF ou CNPJ</label>
        <input id="bureau-document" name="document" required inputMode={type === "cpf" ? "numeric" : "text"} autoComplete="off" spellCheck={false} autoCapitalize="characters" placeholder={type === "cpf" ? "000.000.000-00" : "00.000.000/0000-00"} value={document} maxLength={18}
          onChange={(event) => { const value = event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ""); const nextType = value.length > 11 || /[A-Z]/.test(value) ? "cnpj" : "cpf"; setDocument(nextType === "cnpj" ? maskCnpj(value) : maskCpf(value)); setConsent(false); setCep(""); if (nextType !== type) setChosen(current => current.filter(code => items.some(item => item.code === code && item.documents.includes(nextType)))); }} />
      </div>
      {operator && <div className="form-field"><label htmlFor="bureau-purpose">Finalidade da consulta</label><select id="bureau-purpose" name="purpose" required value={purpose} onChange={(event) => setPurpose(event.target.value)}>
        <option value="" disabled>Escolha a finalidade</option>
        {["Análise de crédito de cliente", "Análise de cadastro de loja", "Cobrança e localização de devedor", "Prevenção à fraude"].map((purpose) => <option key={purpose} value={purpose}>{purpose}</option>)}
      </select></div>}
    </div>
    {bundles.some((bundle) => bundle.items.some((code) => usable.some((item) => item.code === code))) && <div className="bureau-bundles" role="group" aria-label="Pacotes prontos"><span className="bureau-bundles-label">Pacotes prontos</span>
      {bundles.map((bundle) => {
        const codes = [...new Set(bundle.items.filter((code) => usable.some((item) => item.code === code)))].slice(0, 15);
        if (!codes.length) return null;
        const price = usable.filter((item) => codes.includes(item.code)).reduce((sum, item) => sum + item.store_cents, 0);
        const active = codes.length === chosen.length && codes.every((code) => chosen.includes(code));
        return <button key={bundle.name} type="button" className={`filter-chip${active ? " is-active" : ""}`} aria-pressed={active} onClick={() => setChosen(codes)}><strong>{bundle.name}</strong><small>{codes.length} itens · {money(price)}</small></button>;
      })}
    </div>}
    <div className="bureau-selection">
      <span className="form-microcopy" aria-live="polite">{selected.length} de 15 itens selecionados · {type.toUpperCase()}</span>
      {selected.length > 0 && <>
        <a className="button-secondary" href="#revisar-consulta">Revisar seleção</a>
        <button className="button-secondary" type="button" onClick={() => setChosen([])}>Limpar seleção</button>
      </>}
    </div>
    <fieldset className="bureau-item-groups"><legend>O que consultar ({type.toUpperCase()})</legend>
      {BUREAU_GROUPS.map((group) => {
        const groupItems = usable.filter((item) => bureauGroup(item.code) === group);
        if (!groupItems.length) return null;
        return <div key={group}><p className="bureau-group-title">{group}</p><div className="bureau-item-list">
          {groupItems.map((item) => <label key={item.code} className="bureau-check bureau-item-option">
            <input type="checkbox" name="items" value={item.code} checked={chosen.includes(item.code)} disabled={!chosen.includes(item.code) && selected.length >= 15}
              onChange={(event) => setChosen((current) => event.target.checked ? [...current, item.code].slice(0, 15) : current.filter((code) => code !== item.code))} />
            <span><strong>{item.name}</strong><small className="text-muted">{BUREAU_DESCRIPTIONS[item.code] ?? ""} {documentLabel(item.documents)}{item.requires_cep ? " · precisa do CEP" : ""}</small></span>
            <span className="bureau-item-price">{money(item.store_cents)}</span>
          </label>)}
        </div></div>;
      })}
    </fieldset>
    </div>
    <div className="task-review bureau-review" id="revisar-consulta" tabIndex={-1}>
      <h3>Revisar e consultar</h3>
      {selected.length > 0 ? <ul className="bureau-picked" aria-label="Itens escolhidos">{selected.map((item) => <li key={item.code}><span>{item.name}</span><span>{money(item.store_cents)}</span></li>)}</ul>
        : <p className="form-microcopy">Nenhum item escolhido ainda.</p>}
      {needsCep && <div className="form-field"><label htmlFor="bureau-cep">CEP do consultado</label><input id="bureau-cep" name="cep" required inputMode="numeric" placeholder="00000-000" value={cep} onChange={(event) => setCep(maskCep(event.target.value))} /></div>}
      <label className="bureau-check"><input type="checkbox" name="fresh" />
        <span><strong>Fazer nova consulta</strong><br /><small className="text-muted">Deixe desmarcado para reutilizar um resultado recente, quando disponível.</small></span></label>
      <label className="bureau-check"><input type="checkbox" name="consent" required checked={consent} onChange={event => setConsent(event.target.checked)} />
        <span>Tenho autorização do consultado ou finalidade legítima (análise de crédito / prevenção à fraude) — LGPD.</span></label>
      {selected.length > 0 && <dl className="bureau-total" aria-live="polite">
        <div><dt>Total estimado</dt><dd>{money(total)}</dd></div>
        {!operator && <><div><dt>Saldo agora</dt><dd>{money(balanceCents)}</dd></div>
        <div><dt>Saldo depois</dt><dd className={short ? "text-[var(--bad)]" : ""}>{short ? "insuficiente" : money(balanceCents - total)}</dd></div></>}
      </dl>}
      <p className="form-microcopy bureau-next-step" role="status" aria-live="polite">
        {!documentReady ? "Informe um CPF ou CNPJ válido." : !purposeReady ? "Escolha a finalidade da consulta." : !selected.length ? "Escolha pelo menos um item para consultar." : !cepReady ? "Preencha o CEP exigido pelo item selecionado." : !consent ? "Confirme a finalidade legítima ou autorização do consultado." : short ? "O saldo disponível não cobre esta consulta. Recarregue antes de continuar." : `Pronto para consultar ${selected.length} item(ns) por ${money(total)}.`}
      </p>
      <div className="bureau-submit">
        <PendingSubmit className="button-primary" pendingLabel="Consultando…" disabled={preview || !selected.length || short || !consent}><Search size={16} aria-hidden="true" /> Consultar · {money(total)}</PendingSubmit>
        {operator ? <small className="text-muted">Custo pago pela CredCompras. Nenhuma loja é cobrada.</small>
          : <small className={short ? "font-bold text-[var(--bad)]" : "text-muted"}>Saldo: {money(balanceCents)}{short ? " · saldo insuficiente, recarregue" : ""}</small>}
      </div>
    </div>
    </div>
  </form>;
}
