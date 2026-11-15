"use client";

import Link from "next/link";
import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveStoreQuotation, addStoreAftersale } from "@/app/actions/store-modules";
import { postBoard } from "@/app/actions/wave2";
import { updateBoardPost } from "@/app/actions/store-edits";
import { AFTERSALE_KINDS, type StoreQuotation } from "@/lib/store-modules";
import { storeFormValues, type StoreFormState } from "@/lib/store/form-state";
import { StoreModuleTerms } from "@/components/store-modules-forms";

type DraftAction = (previous: StoreFormState, data: FormData) => Promise<StoreFormState>;
function useDraftAction(action: DraftAction) {
  return useActionState<StoreFormState, FormData>(async (previous, data) => {
    try { return await action(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { message: "A conexão falhou. Seus campos foram preservados. Confira o registro antes de tentar novamente.", values: storeFormValues(data, [...data.keys()].filter(key => !key.startsWith("$"))) };
    }
  }, {});
}
const ErrorMessage = ({ state }: { state: StoreFormState }) => state.message ? <p className="form-error form-field-wide" role="alert">{state.message}</p> : null;

export function StoreQuotationForm({ customers, initial, editing, customerId, interestId, requestKey, maxInstallments, today, returnQuery }: {
  customers: { id: string; full_name: string }[]; initial?: Partial<StoreQuotation>; editing?: StoreQuotation;
  customerId?: string; interestId?: string; requestKey: string; maxInstallments: number; today: string; returnQuery: string;
}) {
  const [state, action, pending] = useDraftAction(saveStoreQuotation);
  return <form action={action} className="form-grid" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="id" value={editing?.id ?? ""} /><input type="hidden" name="interest_id" value={interestId ?? ""} /><input type="hidden" name="request_key" value={state.values?.request_key ?? requestKey} /><input type="hidden" name="return_query" value={returnQuery} />
    <ErrorMessage state={state} />
    <label className="form-field form-field-wide">Cliente desta loja<select name="customer_id" required defaultValue={state.values?.customer_id ?? customerId ?? ""}><option value="">Selecione o cliente</option>{customers.map(customer => <option key={customer.id} value={customer.id}>{customer.full_name}</option>)}</select></label>
    <StoreModuleTerms variant="store" value={initial} rawValues={state.values} maxInstallments={maxInstallments} />
    <label className="form-field">Válido até<input name="valid_until" type="date" min={today} required defaultValue={state.values?.valid_until ?? editing?.valid_until ?? today} /></label>
    <label className="form-field">Próximo contato (opcional)<input name="next_contact_on" type="date" min={today} defaultValue={state.values?.next_contact_on ?? editing?.next_contact_on ?? ""} /></label>
    <label className="form-field">Etapa<select name="stage" defaultValue={state.values?.stage ?? editing?.stage ?? "open"}><option value="open">Em conversa</option><option value="sent">Orçamento enviado</option><option value="closed">Encerrado</option></select></label>
    <p className="form-microcopy form-field-wide mb-3">Condições desejadas. Antes de enviar a proposta, confira identidade, cadastro e taxas atuais no formulário de solicitação.</p>
    <div className="inline-actions form-field-wide"><button className="button-primary" disabled={pending}>{pending ? "Salvando…" : "Salvar orçamento"}</button>{editing && <Link className="button-secondary" href="/loja/orcamentos">Cancelar edição</Link>}</div>
  </form>;
}

export function StoreAftersaleForm({ choices, selectedId, requestKey, today, returnQuery, allowedOpticalKinds = [] }: {
  choices: { id: string; label: string }[]; selectedId?: string; requestKey: string; today: string; returnQuery: string;
  allowedOpticalKinds?: string[];
}) {
  const [state, action, pending] = useDraftAction(addStoreAftersale);
  return <form action={action} className="form-grid p-4 pt-0" key={JSON.stringify(state.values ?? {})}>
    <input type="hidden" name="request_key" value={state.values?.request_key ?? requestKey} /><input type="hidden" name="return_query" value={returnQuery} /><ErrorMessage state={state} />
    <label className="form-field form-field-wide">Venda{selectedId ? <><input type="hidden" name="sale_id" value={selectedId} /><input value={choices.find(sale => sale.id === selectedId)?.label ?? "Venda selecionada"} readOnly /></> : <select name="sale_id" required defaultValue={state.values?.sale_id ?? ""}><option value="">Selecione a venda</option>{choices.map(sale => <option key={sale.id} value={sale.id}>{sale.label}</option>)}</select>}</label>
    <label className="form-field">Evento<select name="kind" defaultValue={state.values?.kind ?? "delivery_scheduled"}>{Object.entries(AFTERSALE_KINDS).filter(([key]) => !["sent_to_lab", "ready_for_pickup", "picked_up"].includes(key) || allowedOpticalKinds.includes(key)).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
    <label className="form-field">Data agendada (obrigatória para agendamento)<input name="scheduled_on" type="date" min={today} defaultValue={state.values?.scheduled_on ?? ""} /></label>
    <label className="form-field form-field-wide">Descrição<textarea name="notes" rows={3} minLength={3} maxLength={1000} required defaultValue={state.values?.notes ?? ""} placeholder="Ex.: prazo do laboratório, previsão de retirada ou ajuste combinado." /></label>
    <div className="inline-actions form-field-wide"><button className="button-primary" disabled={pending}>{pending ? "Registrando…" : "Registrar no histórico"}</button></div>
  </form>;
}

export function StoreBoardForm({ post, canPin, preview, returnQuery }: { post?: { id: string; body: string }; canPin: boolean; preview: boolean; returnQuery: string }) {
  const [state, action, pending] = useDraftAction(post ? updateBoardPost : postBoard);
  return <form action={action} className={post ? "complete-editor" : "detail-card complete-card complete-editor"} id={post ? undefined : "novo-recado"} key={JSON.stringify(state.values ?? {})}>
    {post ? <input type="hidden" name="id" value={post.id} /> : <h2>Novo recado</h2>}<input type="hidden" name="return_query" value={returnQuery} /><ErrorMessage state={state} />
    <label className="store-filter-field">{post ? "Mensagem" : "Mensagem para a equipe"}<textarea name="body" rows={4} required maxLength={1000} defaultValue={state.values?.body ?? post?.body ?? ""} disabled={preview} placeholder="Escreva um recado para a equipe…" /></label>
    {!post && <p className="form-microcopy">Até 1.000 caracteres. Não inclua documentos ou dados sigilosos de clientes.</p>}
    <div className="inline-actions">{!post && canPin && <label className="cancel-confirm"><input type="checkbox" name="pinned" value="yes" defaultChecked={state.values?.pinned === "yes"} disabled={preview} />Fixar no topo</label>}<button className={post ? "button-secondary" : "button-primary"} disabled={preview || pending}>{pending ? "Salvando…" : post ? "Salvar alterações" : "Publicar recado"}</button></div>
  </form>;
}
