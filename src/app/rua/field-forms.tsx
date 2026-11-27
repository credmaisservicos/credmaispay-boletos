"use client";

import { useActionState } from "react";
import { logFieldContact, saveFieldGoal, saveOpportunity, type FieldFormState } from "@/app/actions/customer-field-modules";
import type { FieldOpportunity } from "@/lib/customer-field-modules-data";
import type { FieldGoalResult } from "@/lib/field-goal-results-data";

type OpportunityProps = {
  me: { id: string; kind: "coordinator" | "seller" };
  members: { id: string; name: string }[];
  stores: { slug: string; name: string }[];
  stages: Record<string, string>;
  item?: FieldOpportunity;
  returnTo: string;
};

export function OpportunityFields({ me, members, stores, stages, item, returnTo }: OpportunityProps) {
  const [state, formAction, pending] = useActionState<FieldFormState, FormData>(saveOpportunity, {});
  const prefix = item?.id ?? "new";
  return <form action={formAction} className="capp-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
    <input type="hidden" name="id" value={item?.id ?? ""} />
    <input type="hidden" name="return_to" value={returnTo} />
    <label htmlFor={`${prefix}-name`}>Nome do contato</label><input id={`${prefix}-name`} name="full_name" required minLength={3} maxLength={120} defaultValue={state.values?.full_name ?? item?.full_name} />
    <label htmlFor={`${prefix}-phone`}>Celular com DDD</label><input id={`${prefix}-phone`} name="phone" type="tel" inputMode="tel" required maxLength={20} defaultValue={state.values?.phone ?? item?.phone} />
    <label htmlFor={`${prefix}-interest`}>Interesse de compra</label><input id={`${prefix}-interest`} name="interest" required minLength={3} maxLength={200} defaultValue={state.values?.interest ?? item?.interest} />
    <label htmlFor={`${prefix}-store`}>Loja parceira</label><select id={`${prefix}-store`} name="store_slug" required defaultValue={state.values?.store_slug ?? item?.store_slug ?? ""}><option value="" disabled>Escolha a loja</option>{item && !stores.some(store => store.slug === item.store_slug) && <option value={item.store_slug}>{item.store_slug} (indisponível)</option>}{stores.map(store => <option key={store.slug} value={store.slug}>{store.name}</option>)}</select>
    <label htmlFor={`${prefix}-owner`}>Responsável</label>{me.kind === "coordinator"
      ? <select id={`${prefix}-owner`} name="owner_id" defaultValue={state.values?.owner_id ?? item?.owner_id ?? me.id}>{item && !members.some(member => member.id === item.owner_id) && <option value={item.owner_id} disabled>{item.owner_name} (fora da equipe ativa; reatribua)</option>}{members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
      : <><input id={`${prefix}-owner`} value="Você" readOnly /><input type="hidden" name="owner_id" value={me.id} /></>}
    <label htmlFor={`${prefix}-stage`}>Situação do contato</label><select id={`${prefix}-stage`} name="stage" defaultValue={state.values?.stage ?? item?.stage ?? "new"}>{Object.entries(stages).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
    <label htmlFor={`${prefix}-return`}>Próximo retorno (opcional)</label><input id={`${prefix}-return`} name="return_on" type="date" min="2020-01-01" max="2099-12-31" defaultValue={state.values?.return_on ?? item?.return_on ?? ""} />
    <label htmlFor={`${prefix}-notes`}>Notas comerciais (sem CPF ou documentos)</label><textarea id={`${prefix}-notes`} name="notes" rows={3} maxLength={2000} defaultValue={state.values?.notes ?? item?.notes} />
    <button className="capp-button" type="submit" disabled={pending}>{pending ? "Salvando…" : item ? "Salvar alterações" : "Cadastrar oportunidade"}</button>
  </form>;
}

export function FieldContactForm({ item, returnTo }: { item: Pick<FieldOpportunity, "id" | "return_on">; returnTo: string }) {
  const [state, formAction, pending] = useActionState<FieldFormState, FormData>(logFieldContact, {});
  return <form action={formAction} className="capp-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
    <input type="hidden" name="id" value={item.id} /><input type="hidden" name="return_to" value={returnTo} />
    <label htmlFor={`kind-${item.id}`}>Tipo do contato</label><select name="kind" id={`kind-${item.id}`} defaultValue={state.values?.kind ?? "visit"}><option value="visit">Visita realizada</option><option value="call">Ligação</option><option value="message">Mensagem</option></select>
    <label htmlFor={`result-${item.id}`}>Resultado</label><textarea name="result" id={`result-${item.id}`} required minLength={3} maxLength={500} rows={3} defaultValue={state.values?.result ?? ""} />
    <label htmlFor={`date-${item.id}`}>Próximo retorno (opcional)</label><input name="return_on" id={`date-${item.id}`} type="date" defaultValue={state.values?.return_on ?? item.return_on ?? ""} min="2020-01-01" max="2099-12-31" />
    <p className="capp-muted">Deixe a data vazia para concluir o retorno atual.</p>
    <button className="capp-button" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar contato e retorno"}</button>
  </form>;
}

export function FieldGoalForm({ goal, month }: { goal: Pick<FieldGoalResult, "seller_id" | "visits" | "opportunities" | "conversions" | "sales_target_cents" | "max_delinquency_bps">; month: string }) {
  const [state, formAction, pending] = useActionState<FieldFormState, FormData>(saveFieldGoal, {});
  const decimal = (value?: number | null) => value == null ? "" : (value / 100).toFixed(2).replace(".", ",");
  return <form action={formAction} className="capp-form" key={JSON.stringify(state.values ?? {})}>
    {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
    <input type="hidden" name="seller_id" value={goal.seller_id} /><input type="hidden" name="month" value={month} />
    {([["visits", "Visitas", goal.visits], ["opportunities", "Oportunidades", goal.opportunities], ["conversions", "Oportunidades com venda real", goal.conversions]] as const).map(([key, label, value]) => <div key={key}><label htmlFor={`${goal.seller_id}-${key}`}>{label}</label><input name={key} id={`${goal.seller_id}-${key}`} type="number" min="0" max="100000" required defaultValue={state.values?.[key] ?? value} /></div>)}
    <label htmlFor={`${goal.seller_id}-sales-target`}>Valor de vendas desejado (R$)</label>
    <input name="sales_target" id={`${goal.seller_id}-sales-target`} inputMode="decimal" defaultValue={state.values?.sales_target ?? decimal(goal.sales_target_cents)} />
    <label htmlFor={`${goal.seller_id}-delinquency`}>Inadimplência máxima (%)</label>
    <input name="max_delinquency" id={`${goal.seller_id}-delinquency`} inputMode="decimal" defaultValue={state.values?.max_delinquency ?? decimal(goal.max_delinquency_bps)} />
    <p className="capp-muted">Deixe o campo em branco para ficar sem meta para esse indicador.</p>
    <button className="capp-button" type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar metas"}</button>
  </form>;
}
