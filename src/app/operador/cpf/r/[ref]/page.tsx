import { PendingSubmit } from "@/components/pending-submit";
import { ModalAction } from "@/components/modal-action";
import { updateCustomerReference } from "@/app/actions/customer-management";
import { ActionMenu } from "@/components/action-menu";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { linkCpf, unlinkCpf } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { loadCpfLinks } from "@/lib/operator/customers";
import { MessageCircle, Phone, ShieldAlert } from "lucide-react";
import { setCreditLimit } from "@/app/actions/improvements";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { addOperatorCustomerNote, saveOperatorCustomerTags } from "@/app/actions/wave2";
import { deleteOperatorCustomerNote, updateOperatorCustomerNote } from "@/app/actions/operator-edits";
import { CustomerFile } from "@/components/customer-file";
import { ErrorNote } from "@/components/ui";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { cpfHref, openDocument, sealDocument } from "@/lib/security/document-ref.mjs";
import "./ficha-cliente.css";

const CUSTOMER_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type FinanceCustomer = { name: string; cpf: string; phone: string; customer_ids: string[]; store_ids: string[] };

/** Profile of one CPF across every store: identity and situation on top, sticky actions and sections, then purchases, notes, registrations, credit and links. */
export default async function CpfOverviewPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ cadastro?: string; referencia?: string; limite?: string; preaprovado?: string; erro?: string; nota?: string; etiquetas?: string; vinculo?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role, "credit");
  const [{ ref }, query] = await Promise.all([params, searchParams]);
  if (CUSTOMER_ID.test(ref) && operatorCan(membership.operator_role, "finance")) {
    const { data, error } = await client.rpc("operator_finance_customer", { p_customer_id: ref });
    if (error) return <div className="page-content"><ErrorNote retry>Não foi possível carregar a ficha financeira.</ErrorNote></div>;
    const customer = data as FinanceCustomer | null;
    if (!customer) notFound();
    const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", customer.store_ids);
    return <div className="page-content ob-page">
      <header className="ob-hello"><div><h1>{customer.name}</h1><p>CPF {customer.cpf}</p></div><div className="ob-acts">
        {telHref(customer.phone) && <a className="ob-btn" href={telHref(customer.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
        <Link className="ob-btn" href="/operador/vencidas">Parcelas vencidas</Link>
      </div></header>
      <CustomerFile client={client} customerIds={customer.customer_ids} area="operator" storeNames={new Map(stores.map(store => [store.id, store.name]))} section="compras" />
    </div>;
  }
  if (!canCredit) redirect("/operador/clientes");
  // Opaque, expiring reference: the CPF never appears in the address bar, history or logs.
  const cpf = openDocument(ref) ?? "";
  if (!/^[0-9]{11}$/.test(cpf)) notFound();
  const [{ data: customers }, { data: restriction }, { data: limit, error: limitError }, { data: preapproval }, principal, bureau] = await Promise.all([
    client.from("customers").select("id, store_id, full_name, phone, email, city, state, created_at, archived_at").eq("cpf", cpf),
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason, set_at").eq("cpf", cpf).maybeSingle(),
    client.from("cpf_preapprovals").select("id, amount_cents, max_installments, valid_until, note, created_at").eq("cpf", cpf).is("revoked_at", null).maybeSingle(),
    canCredit ? client.rpc("operator_cpf_principal", { p_cpf: cpf }) : null,
    canCredit ? client.from("bureau_consultations").select("id, created_at, status").eq("document", cpf).eq("document_type", "cpf").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5) : null,
  ]);
  const today = todayInBrazil();
  const customerIds = (customers ?? []).map((row) => row.id);
  const [{ data: notes }, { data: tagRow }, { data: optouts }, { data: references }] = await Promise.all([
    client.from("operator_customer_notes").select("id, body, created_at, created_by").eq("cpf", cpf).order("created_at", { ascending: false }).limit(50),
    client.from("operator_customer_tags").select("tags").eq("cpf", cpf).maybeSingle(),
    client.from("contact_optouts").select("channel, reason").eq("cpf", cpf),
    customerIds.length ? client.from("customer_references").select("id, customer_id, name, phone, relation").in("customer_id", customerIds).order("created_at") : Promise.resolve({ data: [] as { id: string; customer_id: string; name: string; phone: string; relation: string }[] }),
  ]);
  const blockedChannels = new Set((optouts ?? []).map((row) => row.channel));
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map((row) => row.store_id));
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const name = customers?.[0]?.full_name ?? "CPF sem cadastro";
  const back = cpfHref(cpf);
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const links = await loadCpfLinks(client, cpf);

  return <div className="page-content">
    <header className="ob-card ob-dark fc-head">
      <div className="fc-id"><span className="fc-avatar" aria-hidden="true">{initials(name)}</span>
        <div><h1>{name}</h1><p>{formatCpf(cpf)} · {[...new Set((customers ?? []).map((row) => storeName.get(row.store_id) ?? "Loja"))].join(", ") || "Sem cadastro em nenhuma loja"}</p>
          <div className="ob-chips">
            {restriction && <span className="ob-chip is-on">CPF restrito</span>}
            {preapproval && <span className="ob-chip">Pré-aprovado até {formatCents(Number(preapproval.amount_cents))}</span>}
            {limit && <span className="ob-chip">Limite {formatCents(Number(limit.limit_cents))}</span>}
            {blockedChannels.size > 0 && <span className="ob-chip">Não contatar</span>}
            {(tagRow?.tags ?? []).map((tag: string) => <span key={tag} className="ob-chip">{tag}</span>)}
          </div></div></div>
      <p className="ob-quiet">A decisão de crédito continua manual em cada solicitação.</p>
    </header>
    {query.referencia && <p className="info-banner" role="status">Referência atualizada.</p>}
    {query.erro === "referencia" && <p className="form-error" role="alert">Não foi possível salvar a referência. Confira nome, telefone com DDD e relação.</p>}
    {query.cadastro && <p className="info-banner" role="status">Cadastro atualizado.</p>}
    {query.erro === "gestao" && <p className="form-error" role="alert">Não foi possível alterar o cadastro. Exclusão exige ausência de vínculos e histórico de acesso.</p>}
    {query.limite && <div className="info-banner" role="status">Limite de crédito atualizado.</div>}
    {query.preaprovado && <div className="info-banner" role="status">{query.preaprovado === "revogado" ? "Pré-aprovação revogada." : "Pré-aprovação salva."}</div>}
    {query.erro === "preaprovado" && <div className="form-error" role="alert">Não foi possível salvar a pré-aprovação. Confira o valor (mínimo R$ 1,00), as parcelas (1 a 24) e a validade (de hoje até 1 ano).</div>}
    {query.erro === "limite" && <div className="form-error" role="alert">Informe um limite válido em reais.</div>}
    {restriction && <div className="form-error" role="alert"><ShieldAlert size={14} className="mr-1 inline" />CPF na lista interna de restrição desde {formatDateTime(restriction.created_at)}: {restriction.reason}</div>}
    {(query.nota || query.etiquetas) && <div className="info-banner" role="status">{query.nota === "removida" ? "Nota excluída." : "Ficha atualizada."}</div>}
    {query.erro === "nota" && <div className="form-error" role="alert">Não foi possível salvar a nota. Escreva algum texto; só quem escreveu a nota pode editá-la ou excluí-la.</div>}
    {query.erro === "etiquetas" && <div className="form-error" role="alert">Não foi possível salvar as etiquetas e os pedidos de contato. Tente de novo.</div>}
    {query.erro === "naocontatar" && <div className="form-error" role="alert">Atenção: os pedidos de “não contatar” não foram salvos. Marque os canais e clique em Salvar de novo antes de contatar o cliente.</div>}
    <div className="fc-sticky">
      <nav className="fc-tabs" aria-label="Seções da ficha"><a href="#visao">Compras e histórico</a><a href="#notas">Notas</a><a href="#cadastros">Cadastros</a><a href="#credito">Crédito</a>{canCredit && <a href="#consultas-cpf">Consultas de crédito</a>}<a href="#mesma-pessoa">Mesma pessoa</a></nav>
      <div className="fc-actions" aria-label="Ações rápidas do cliente">
        {telHref(customers?.[0]?.phone) && <a className="ob-btn" href={telHref(customers?.[0]?.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
        {whatsappHref(customers?.[0]?.phone) && <a className="ob-btn" href={whatsappHref(customers?.[0]?.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
        {canCredit && <Link className="ob-btn is-dark" href={`/operador/consultas?ref=${sealDocument(cpf) ?? ""}#consultar`}>Consultar CPF</Link>}
        <Link className="ob-btn" href="#pre-aprovado">Pré-aprovar</Link>
        <Link className="ob-btn" href="#notas">Nova nota</Link>
        <Link className="ob-btn" href={`/operador/atendimentos?ref=${sealDocument(cpf) ?? ""}&filtro=todos`}>Atendimentos</Link>
        <Link className="ob-btn" href={`/operador/restricoes?ref=${sealDocument(cpf) ?? ""}`}>{canCredit ? "Restrições do CPF" : "Ver restrições"}</Link>
      </div>
    </div>
    <div id="visao" className="fc-anchor"><CustomerFile client={client} customerIds={customerIds} area="operator" storeNames={storeName} /></div>
    <p className="ob-quiet mt-2">Acordo, cancelamento e 2ª via do carnê ficam em cada compra da tabela acima.</p>
    <div className="fc-cols mt-3">
        <section className="ob-card fc-anchor" id="notas">
          <h2>Notas internas</h2><p>Só a CredMaisPay vê. Ex.: combinados, comportamento de pagamento, contexto.</p>
          <ModalAction label="Escrever nota" title="Escrever nota"><form action={addOperatorCustomerNote} className="decision-form"><input type="hidden" name="cpf" value={cpf} /><textarea name="body" rows={2} required maxLength={2000} placeholder="Escreva uma nota…" /><PendingSubmit className="button-secondary">Adicionar nota</PendingSubmit></form></ModalAction>
          {(notes ?? []).length === 0 && <p className="status-explainer">Nenhuma nota ainda.</p>}
          <ol className="timeline mt-2">{(notes ?? []).map((note) => <li key={note.id}><small>{formatDateTime(note.created_at)}</small><span>{note.body}</span>
            {note.created_by === user.id && <div className="inline-actions">
              <ModalAction label="Editar" title="Editar nota">
                <form action={updateOperatorCustomerNote} className="boleto-form"><input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="id" value={note.id} /><textarea name="body" rows={2} required maxLength={2000} defaultValue={note.body} aria-label="Nota" /><PendingSubmit className="button-primary !min-h-9">Salvar nota</PendingSubmit></form>
              </ModalAction>
              <ConfirmAction action={deleteOperatorCustomerNote} hidden={{ cpf, id: note.id }} label="Excluir" warning="A nota é apagada da ficha." confirmLabel="Confirmo a exclusão da nota" />
            </div>}
          </li>)}</ol>
        </section>
        <section className="ob-card">
          <h2>Etiquetas e contato</h2><p>Etiquetas para organizar e pedidos de “não perturbe” (a cobrança pelo sistema respeita).</p>
          {(tagRow?.tags ?? []).length > 0 && <p className="mt-2">{(tagRow?.tags ?? []).map((tag: string) => <span key={tag} className="tag-pill">{tag}</span>)}</p>}
          {blockedChannels.size > 0 && <p className="status-explainer">Não contatar: {[...blockedChannels].map(channel => channel === "all" ? "nenhum canal" : channel === "email" ? "e-mail" : "WhatsApp").join(", ")}</p>}
          <ModalAction label="Editar etiquetas e contato" title="Editar etiquetas e contato">
          <form action={saveOperatorCustomerTags} className="decision-form">
            <input type="hidden" name="cpf" value={cpf} />
            <div className="form-field"><label htmlFor="op-tags">Etiquetas (separe por vírgula)</label><input id="op-tags" name="tags" defaultValue={(tagRow?.tags ?? []).join(", ")} placeholder="ex.: bom pagador, ligar à tarde" /></div>
            <fieldset className="grid gap-1"><legend className="form-microcopy">Não contatar por</legend>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="whatsapp" defaultChecked={blockedChannels.has("whatsapp")} /> WhatsApp</label>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="email" defaultChecked={blockedChannels.has("email")} /> E-mail</label>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="all" defaultChecked={blockedChannels.has("all")} /> Nenhum canal</label>
            </fieldset>
            <div className="form-field"><label htmlFor="op-optout-reason">Motivo do pedido (opcional)</label><input id="op-optout-reason" name="optout_reason" maxLength={300} defaultValue={optouts?.[0]?.reason ?? ""} /></div>
            <PendingSubmit className="button-secondary">Salvar etiquetas e contato</PendingSubmit>
          </form></ModalAction>
        </section>
    </div>
    <div className="fc-cols mb-3">
        <section className="ob-card fc-anchor" id="cadastros">
          <h2>Cadastros</h2><p>Dados informados por cada loja.</p>
          <ol className="timeline">{(customers ?? []).map((row) => <li key={row.id}><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><small>{formatDay(row.created_at.slice(0, 10))}</small><span>{row.phone} · {row.email} · {[row.city, row.state].filter(Boolean).join("/")}{row.archived_at ? " · arquivado na loja" : ""}</span>{canCredit && <CustomerManagementMenu id={row.id} archived={Boolean(row.archived_at)} operator/>}</li>)}</ol>
          {(references ?? []).length > 0 && <><h3 className="mt-3 text-sm font-semibold">Contatos de referência</h3><ul className="action-list">{(references ?? []).map((ref) => <li key={ref.id} className="action-item"><div className="min-w-0"><strong>{ref.name}</strong><small>{ref.relation} · {ref.phone}</small></div>{canCredit && <ActionMenu title="Ações da referência"><details><summary className="table-link disclosure-button">Editar referência</summary><form action={updateCustomerReference} className="decision-form"><input type="hidden" name="id" value={ref.id}/><input type="hidden" name="customer_id" value={ref.customer_id}/><label>Nome<input name="name" required minLength={2} maxLength={120} defaultValue={ref.name}/></label><label>Telefone com DDD<input name="phone" type="tel" required maxLength={18} defaultValue={ref.phone}/></label><label>Relação<select name="relation" defaultValue={ref.relation}>{[["familiar","Familiar"],["conjuge","Cônjuge"],["amigo","Amigo(a)"],["trabalho","Trabalho"],["vizinho","Vizinho(a)"],["outro","Outro"]].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><PendingSubmit className="button-primary">Salvar referência</PendingSubmit></form></details></ActionMenu>}</li>)}</ul></>}
        </section>
        <section className="ob-card fc-anchor" id="credito">
          <h2>Limite de crédito manual</h2><p>Se a proposta passar do limite considerando o saldo atual, o analista precisa justificar a aprovação.</p>
          {limitError && <ErrorNote retry>Não foi possível consultar o limite.</ErrorNote>}
          {limit && <p className="status-explainer">Atual: {formatCents(Number(limit.limit_cents))}{limit.reason ? ` · ${limit.reason}` : ""} · definido em {formatDateTime(limit.set_at)}</p>}
          {canCredit && (principal?.error || principal?.data == null ? <ErrorNote retry>Não foi possível calcular a exposição de crédito.</ErrorNote> : <p>Principal em aberto e reservado <strong>{formatCents(Number(principal.data))}</strong>. Considera as compras ativas e aprovações vigentes sem venda deste CPF.</p>)}
          {canCredit ? <ModalAction label={limit ? "Alterar limite" : "Definir limite"} title="Limite de crédito do CPF" subtitle={`${name} · ${formatCpf(cpf)} · referência desta pessoa nas lojas`}><form action={setCreditLimit} className="decision-form">
            <input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} />
            <div className="form-field"><label htmlFor="limit">Limite (R$)</label><input id="limit" name="limit" inputMode="decimal" defaultValue={limit ? (Number(limit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></div>
            <div className="form-field"><label htmlFor="limit-reason">Motivo (opcional)</label><input id="limit-reason" name="reason" maxLength={300} defaultValue={limit?.reason ?? ""} /></div>
            <div className="inline-actions"><PendingSubmit className="button-primary">Salvar limite</PendingSubmit></div>
          </form></ModalAction> : <p className="status-explainer">Somente analistas e administradores definem limites.</p>}
          {canCredit && limit && <div className="mt-2"><ConfirmAction action={setCreditLimit} hidden={{ cpf, return_to: back, remove: "1" }} label="Remover limite" warning="O CPF fica sem limite manual: a análise deixa de avisar quando a proposta passa do valor." confirmLabel="Confirmo a remoção do limite" /></div>}
        </section>
    </div>
    {canCredit && <section className="ob-card fc-anchor mb-3" id="consultas-cpf">
      <h2>Consultas de crédito do CPF</h2><p>Até cinco consultas registradas mais recentes.</p>
      {bureau?.error ? <ErrorNote retry>Não foi possível consultar o histórico do bureau.</ErrorNote> : bureau?.data?.length ? <ol className="timeline">{bureau.data.map((row) => <li key={row.id}>
        <Link className="table-link" href={`/operador/consultas/${row.id}`}>{formatDateTime(row.created_at)}</Link>
        <span>{(BUREAU_STATUS[row.status] ?? [row.status])[0]}</span>
      </li>)}</ol> : <p className="ob-quiet">Nenhuma consulta registrada para este CPF.</p>}
    </section>}
    <section className="ob-card mb-3" id="pre-aprovado">
      <h2>Crédito pré-aprovado</h2><p>Oferta para o cliente comprar de novo: a loja e o app do cliente mostram o valor. Não aprova nada sozinho; cada compra passa pela análise normal.</p>
      {preapproval && <p className="status-explainer">{preapproval.valid_until < today ? "Vencida: " : "Atual: "}até {formatCents(Number(preapproval.amount_cents))}{preapproval.max_installments ? ` em até ${preapproval.max_installments}x` : ""} · válida até {formatDay(preapproval.valid_until)}{preapproval.note ? ` · ${preapproval.note}` : ""} · concedida em {formatDateTime(preapproval.created_at)}</p>}
      {canCredit ? <ModalAction label={preapproval ? "Substituir pré-aprovação" : "Conceder pré-aprovação"} title="Pré-aprovação" subtitle={`${name} · ${formatCpf(cpf)} · oferta deste CPF`} wide><form action={grantPreapproval} className="decision-form">
        <input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} />
        <div className="form-field"><label htmlFor="pre-amount">Valor pré-aprovado (R$)</label><input id="pre-amount" name="amount" inputMode="decimal" required placeholder="Ex.: 1.500,00" /></div>
        <div className="form-field"><label htmlFor="pre-installments">Máximo de parcelas (opcional)</label><input id="pre-installments" name="max_installments" type="number" min={1} max={24} /></div>
        <div className="form-field"><label htmlFor="pre-until">Válido até</label><input id="pre-until" name="valid_until" type="date" required min={today} max={todayInBrazil(366)} /></div>
        <div className="form-field"><label htmlFor="pre-note">Observação interna (opcional)</label><input id="pre-note" name="note" maxLength={300} placeholder="Ex.: bom pagador, 2 compras quitadas" /></div>
        <div><PendingSubmit className="button-primary">{preapproval ? "Substituir pré-aprovação" : "Conceder pré-aprovação"}</PendingSubmit></div>
      </form></ModalAction> : <p className="status-explainer">Somente analistas e administradores concedem pré-aprovação.</p>}
      {canCredit && preapproval && <div className="mt-2"><ConfirmAction action={revokePreapproval} hidden={{ id: preapproval.id, return_to: back }} label="Revogar pré-aprovação" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" /></div>}
    </section>
    <section className="ob-card mb-3" id="mesma-pessoa">
      <h2>Mesma pessoa (outros CPFs)</h2><p>CPFs marcados pela equipe como da mesma pessoa. A dívida de um aparece na análise do outro; é um aviso, a decisão continua manual.</p>
      {query.vinculo && <p className="info-banner" role="status">{query.vinculo === "removido" ? "Vínculo removido." : "Vínculo registrado."}</p>}
      {query.erro?.startsWith("vinculo") && <p className="form-error" role="alert">{query.erro === "vinculo-duplicado" ? "Esses CPFs já estão vinculados." : query.erro === "vinculo-remover" ? "Não foi possível remover o vínculo. Atualize a página; só administradores desvinculam CPFs." : "Não foi possível salvar. Confira o CPF (11 dígitos, diferente deste) e o motivo (3 a 300 caracteres)."}</p>}
      {links.length === 0 ? <p className="status-explainer">Nenhum outro CPF vinculado.</p> : <ul className="action-list">{links.map((link) => <li key={link.id} className={`action-item ${link.overdue > 0 ? "is-danger" : ""}`}>
        <div className="min-w-0"><Link className="row-title" href={cpfHref(link.other)}>CPF {formatCpf(link.other)}</Link>
          <small>Em aberto {formatCents(link.open)} · vencido {formatCents(link.overdue)} · {link.reason} · {formatDateTime(link.created_at)}</small></div>
        {canAdmin && <ConfirmAction action={unlinkCpf} hidden={{ id: link.id, cpf }} label="Desvincular" warning="Os dois CPFs deixam de ser tratados como a mesma pessoa." confirmLabel="Confirmo a remoção do vínculo" />}
      </li>)}</ul>}
      {canCredit && <ModalAction label="Vincular outro CPF" title="Vincular outro CPF" subtitle={`${name} · ${formatCpf(cpf)}`}><form action={linkCpf} className="decision-form mt-2">
        <input type="hidden" name="cpf" value={cpf} />
        <p className="form-microcopy">Confirme a identidade antes de vincular. As próximas análises passarão a mostrar a dívida de ambos os registros.</p>
        <div className="form-field"><label htmlFor="link-cpf">Outro CPF da mesma pessoa</label><input id="link-cpf" name="other_cpf" inputMode="numeric" required placeholder="000.000.000-00" /></div>
        <div className="form-field"><label htmlFor="link-reason">Motivo</label><input id="link-reason" name="reason" required minLength={3} maxLength={300} placeholder="Ex.: mesmo telefone e endereço, documento conferido" /></div>
        <div><PendingSubmit className="button-secondary">Vincular CPF</PendingSubmit></div>
      </form></ModalAction>}
    </section>
  </div>;
}
