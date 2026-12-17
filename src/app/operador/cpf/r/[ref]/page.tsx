import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MessageCircle, Phone, ShieldAlert } from "lucide-react";
import { updateCustomerReference } from "@/app/actions/customer-management";
import { linkCpf, unlinkCpf } from "@/app/actions/compliance";
import { setCreditLimit } from "@/app/actions/improvements";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { addOperatorCustomerNote, saveOperatorCustomerTags } from "@/app/actions/wave2";
import { deleteOperatorCustomerNote, updateOperatorCustomerNote } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { CustomerFile } from "@/components/customer-file";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { AdminAlert, AdminBadge, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { ErrorNote } from "@/components/ui";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { loadCpfLinks } from "@/lib/operator/customers";
import { telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { cpfHref, openDocument, sealDocument } from "@/lib/security/document-ref.mjs";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./operator-cpf-profile.css";

const CUSTOMER_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type FinanceCustomer = { name: string; cpf: string; phone: string; customer_ids: string[]; store_ids: string[] };

export default async function CpfOverviewPage({ params, searchParams }: { params: Promise<{ ref: string }>; searchParams: Promise<{ cadastro?: string; referencia?: string; limite?: string; preaprovado?: string; erro?: string; nota?: string; etiquetas?: string; vinculo?: string }> }) {
  const { client, membership, user } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role, "credit");
  const [{ ref }, query] = await Promise.all([params, searchParams]);
  if (CUSTOMER_ID.test(ref) && operatorCan(membership.operator_role, "finance")) {
    const { data, error } = await client.rpc("operator_finance_customer", { p_customer_id: ref });
    if (error) return <AdminScreen width="readable"><ErrorNote retry>Não foi possível carregar a ficha financeira.</ErrorNote></AdminScreen>;
    const customer = data as FinanceCustomer | null;
    if (!customer) notFound();
    const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", customer.store_ids);
    return <AdminScreen><AdminHeading title={customer.name} eyebrow="Visão financeira" description={`CPF ${formatCpf(customer.cpf)}`} actions={<div className="cpf-profile-actions">{telHref(customer.phone) && <a className="a2-button is-secondary" href={telHref(customer.phone)!}><Phone size={16} aria-hidden="true" /> Ligar</a>}<Link className="a2-button is-primary" href="/operador/vencidas">Parcelas vencidas</Link></div>} /><AdminPanel title="Compras e histórico"><CustomerFile client={client} customerIds={customer.customer_ids} area="operator" storeNames={new Map(stores.map(store => [store.id, store.name]))} section="compras" /></AdminPanel></AdminScreen>;
  }
  if (!canCredit) redirect("/operador/clientes");
  const cpf = openDocument(ref) ?? "";
  if (!/^[0-9]{11}$/.test(cpf)) notFound();
  const [{ data: customers }, { data: restriction }, { data: limit, error: limitError }, { data: preapproval }, principal, bureau] = await Promise.all([
    client.from("customers").select("id, store_id, full_name, phone, email, city, state, created_at, archived_at").eq("cpf", cpf),
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason, set_at").eq("cpf", cpf).maybeSingle(),
    client.from("cpf_preapprovals").select("id, amount_cents, max_installments, valid_until, note, created_at").eq("cpf", cpf).is("revoked_at", null).maybeSingle(),
    client.rpc("operator_cpf_principal", { p_cpf: cpf }),
    client.from("bureau_consultations").select("id, created_at, status").eq("document", cpf).eq("document_type", "cpf").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(5),
  ]);
  const today = todayInBrazil();
  const customerIds = (customers ?? []).map(row => row.id);
  const [{ data: notes }, { data: tagRow }, { data: optouts }, { data: references }] = await Promise.all([
    client.from("operator_customer_notes").select("id, body, created_at, created_by").eq("cpf", cpf).order("created_at", { ascending: false }).limit(50),
    client.from("operator_customer_tags").select("tags").eq("cpf", cpf).maybeSingle(),
    client.from("contact_optouts").select("channel, reason").eq("cpf", cpf),
    customerIds.length ? client.from("customer_references").select("id, customer_id, name, phone, relation").in("customer_id", customerIds).order("created_at") : Promise.resolve({ data: [] as { id: string; customer_id: string; name: string; phone: string; relation: string }[] }),
  ]);
  const blockedChannels = new Set((optouts ?? []).map(row => row.channel));
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", (customers ?? []).map(row => row.store_id));
  const storeName = new Map(stores.map(row => [row.id, row.name]));
  const name = customers?.[0]?.full_name ?? "CPF sem cadastro";
  const back = cpfHref(cpf);
  const canAdmin = operatorCan(membership.operator_role, "admin");
  const links = await loadCpfLinks(client, cpf);
  const returnTo = sealDocument(cpf) ?? "";
  const errors: Record<string, string> = {
    referencia: "Não foi possível salvar a referência. Confira nome, telefone com DDD e relação.",
    gestao: "Não foi possível alterar o cadastro. Exclusão exige ausência de vínculos e histórico de acesso.",
    preaprovado: "Não foi possível salvar a pré-aprovação. Confira valor, parcelas e validade.",
    limite: "Informe um limite válido em reais.",
    nota: "Não foi possível salvar a nota. Só quem a escreveu pode editá-la ou excluí-la.",
    etiquetas: "Não foi possível salvar etiquetas e pedidos de contato. Tente de novo.",
    naocontatar: "Os pedidos de não contatar não foram salvos. Salve antes de falar com o cliente.",
  };

  return <AdminScreen>
    <AdminHeading eyebrow="Perfil do cliente" title={name} description={`${formatCpf(cpf)} · ${[...new Set((customers ?? []).map(row => storeName.get(row.store_id) ?? "Loja"))].join(", ") || "Sem cadastro em loja"}`} actions={<div className="cpf-profile-actions">
      {telHref(customers?.[0]?.phone) && <a className="a2-button is-secondary" href={telHref(customers?.[0]?.phone)!}><Phone size={16} aria-hidden="true" /> Ligar</a>}
      {whatsappHref(customers?.[0]?.phone) && <a className="a2-button is-secondary" href={whatsappHref(customers?.[0]?.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden="true" /> WhatsApp</a>}
      <Link className="a2-button is-primary" href={`/operador/consultas?ref=${returnTo}#consultar`}>Consultar CPF</Link>
    </div>} />
    <div className="cpf-profile-status">
      {restriction && <AdminBadge tone="danger">CPF restrito</AdminBadge>}{preapproval && <AdminBadge tone="success">Pré-aprovado até {formatCents(Number(preapproval.amount_cents))}</AdminBadge>}{limit && <AdminBadge tone="info">Limite {formatCents(Number(limit.limit_cents))}</AdminBadge>}{blockedChannels.size > 0 && <AdminBadge tone="warning">Não contatar</AdminBadge>}{(tagRow?.tags ?? []).map((tag: string) => <AdminBadge key={tag}>{tag}</AdminBadge>)}
      <span>A decisão de crédito é manual em cada solicitação.</span>
    </div>
    {query.referencia && <AdminAlert tone="success">Referência atualizada.</AdminAlert>}{query.cadastro && <AdminAlert tone="success">Cadastro atualizado.</AdminAlert>}{query.limite && <AdminAlert tone="success">Limite de crédito atualizado.</AdminAlert>}{query.preaprovado && <AdminAlert tone="success">{query.preaprovado === "revogado" ? "Pré-aprovação revogada." : "Pré-aprovação salva."}</AdminAlert>}
    {query.erro && errors[query.erro] && <AdminAlert tone="danger">{errors[query.erro]}</AdminAlert>}{(query.nota || query.etiquetas) && <AdminAlert tone="success">{query.nota === "removida" ? "Nota excluída." : "Ficha atualizada."}</AdminAlert>}
    {restriction && <AdminAlert tone="warning"><ShieldAlert size={16} aria-hidden="true" /> Restrição ativa desde {formatDateTime(restriction.created_at)}: {restriction.reason}</AdminAlert>}
    <nav className="cpf-profile-nav" aria-label="Seções da ficha"><a href="#compras">Compras</a><a href="#cadastros">Cadastros</a><a href="#credito">Crédito</a><a href="#notas">Notas e contato</a><a href="#vinculos">CPFs relacionados</a></nav>
    <div className="cpf-profile-grid">
      <div className="cpf-profile-main">
        <div id="compras" className="cpf-profile-anchor"><AdminPanel title="Compras e histórico" description="Operações e pagamentos associados a este cliente."><CustomerFile client={client} customerIds={customerIds} area="operator" storeNames={storeName} /></AdminPanel></div>
        <div className="cpf-profile-columns">
          <AdminPanel title="Cadastros em lojas" description="Dados informados pelas lojas.">
            {(customers ?? []).length ? <div className="cpf-profile-list">{customers!.map(row => <article key={row.id} className="cpf-profile-record"><div><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><small>{formatDay(row.created_at.slice(0, 10))}{row.archived_at ? " · arquivado" : ""}</small><p>{row.phone} · {row.email} · {[row.city, row.state].filter(Boolean).join("/")}</p></div><CustomerManagementMenu id={row.id} archived={Boolean(row.archived_at)} operator /></article>)}</div> : <p className="cpf-profile-muted">Nenhum cadastro de loja.</p>}
            {(references ?? []).length > 0 && <><h3 className="cpf-profile-subtitle">Referências</h3>{references!.map(item => <article key={item.id} className="cpf-profile-record"><div><strong>{item.name}</strong><small>{item.relation} · {item.phone}</small></div><details className="cpf-profile-actions-menu"><summary className="a2-button is-secondary" aria-label={`Ações da referência ${item.name}`}>Ações</summary><div><details><summary className="a2-button is-secondary">Editar</summary><form action={updateCustomerReference} className="cpf-profile-form"><input type="hidden" name="id" value={item.id} /><input type="hidden" name="customer_id" value={item.customer_id} /><label>Nome<input name="name" required minLength={2} maxLength={120} defaultValue={item.name} /></label><label>Telefone<input name="phone" type="tel" required maxLength={18} defaultValue={item.phone} /></label><label>Relação<select name="relation" defaultValue={item.relation}>{[["familiar", "Familiar"], ["conjuge", "Cônjuge"], ["amigo", "Amigo(a)"], ["trabalho", "Trabalho"], ["vizinho", "Vizinho(a)"], ["outro", "Outro"]].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><PendingSubmit className="a2-button is-primary">Salvar</PendingSubmit></form></details></div></details></article>)}</>}
          </AdminPanel>
          <AdminPanel title="Notas internas" description="Visíveis somente para a equipe CredCompras." actions={<ModalAction label="Nova nota" title="Nova nota" triggerClassName="a2-button is-secondary"><form action={addOperatorCustomerNote} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><textarea name="body" rows={3} required maxLength={2000} placeholder="Registre um contexto importante" /><PendingSubmit className="a2-button is-primary">Salvar nota</PendingSubmit></form></ModalAction>}>
            
            {(notes ?? []).length ? <ol className="cpf-profile-notes">{notes!.map(note => <li key={note.id}><time>{formatDateTime(note.created_at)}</time><p>{note.body}</p>{note.created_by === user.id && <div className="cpf-profile-actions"><ModalAction label="Editar" title="Editar nota"><form action={updateOperatorCustomerNote} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="id" value={note.id} /><textarea name="body" rows={3} required maxLength={2000} defaultValue={note.body} /><PendingSubmit className="a2-button is-primary">Salvar alteração</PendingSubmit></form></ModalAction><ConfirmAction action={deleteOperatorCustomerNote} hidden={{ cpf, id: note.id }} label="Excluir" warning="A nota será removida da ficha." confirmLabel="Confirmo a exclusão" /></div>}</li>)}</ol> : <p className="cpf-profile-muted">Nenhuma nota registrada.</p>}
          </AdminPanel>
        </div>
        {canCredit && <AdminPanel title="Consultas de crédito" description="Até cinco consultas mais recentes registradas para este CPF.">{bureau?.error ? <ErrorNote retry>Não foi possível carregar o histórico do bureau.</ErrorNote> : bureau?.data?.length ? <div className="cpf-profile-list">{bureau.data.map(row => <Link className="cpf-profile-record cpf-profile-link" key={row.id} href={`/operador/consultas/${row.id}`}><strong>{formatDateTime(row.created_at)}</strong><span>{(BUREAU_STATUS[row.status] ?? [row.status])[0]}</span></Link>)}</div> : <p className="cpf-profile-muted">Nenhuma consulta registrada.</p>}</AdminPanel>}
      </div>
      <aside className="cpf-profile-side">
        <AdminPanel title="Limite de crédito" description="Controle manual da exposição total deste CPF.">
          {limitError && <ErrorNote retry>Não foi possível consultar o limite.</ErrorNote>}{limit && <p className="cpf-profile-current">{formatCents(Number(limit.limit_cents))}<small>{limit.reason || "Sem justificativa"} · definido em {formatDateTime(limit.set_at)}</small></p>}
          {principal?.error || principal?.data == null ? <ErrorNote retry>Não foi possível calcular a exposição.</ErrorNote> : <p className="cpf-profile-muted">Em aberto e reservado: <strong>{formatCents(Number(principal.data))}</strong></p>}
          <ModalAction label={limit ? "Alterar limite" : "Definir limite"} title="Limite de crédito"><form action={setCreditLimit} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} /><label>Limite (R$)<input name="limit" inputMode="decimal" defaultValue={limit ? (Number(limit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></label><label>Motivo (opcional)<input name="reason" maxLength={300} defaultValue={limit?.reason ?? ""} /></label><PendingSubmit className="a2-button is-primary">Salvar limite</PendingSubmit></form></ModalAction>
          {limit && <ConfirmAction action={setCreditLimit} hidden={{ cpf, return_to: back, remove: "1" }} label="Remover limite" warning="O CPF ficará sem limite manual." confirmLabel="Confirmo a remoção" />}
        </AdminPanel>
        <AdminPanel title="Etiquetas e contato" description="Respeite sempre os pedidos de não contatar.">
          <p className="cpf-profile-muted">{blockedChannels.size ? `Canais bloqueados: ${[...blockedChannels].map(channel => channel === "all" ? "todos" : channel === "email" ? "e-mail" : "WhatsApp").join(", ")}` : "Nenhum bloqueio de contato."}</p>
          <ModalAction label="Editar preferências" title="Etiquetas e contato"><form action={saveOperatorCustomerTags} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><label>Etiquetas, separadas por vírgula<input name="tags" defaultValue={(tagRow?.tags ?? []).join(", ")} placeholder="Ex.: retorno, prioridade" /></label><fieldset><legend>Não contatar por</legend><label><input type="checkbox" name="optout" value="whatsapp" defaultChecked={blockedChannels.has("whatsapp")} /> WhatsApp</label><label><input type="checkbox" name="optout" value="email" defaultChecked={blockedChannels.has("email")} /> E-mail</label><label><input type="checkbox" name="optout" value="all" defaultChecked={blockedChannels.has("all")} /> Todos os canais</label></fieldset><label>Motivo (opcional)<input name="optout_reason" maxLength={300} defaultValue={optouts?.[0]?.reason ?? ""} /></label><PendingSubmit className="a2-button is-primary">Salvar preferências</PendingSubmit></form></ModalAction>
        </AdminPanel>
        <AdminPanel title="Pré-aprovação" description="Oferta não garante aprovação de uma nova compra.">
          {preapproval && <p className="cpf-profile-current">{preapproval.valid_until < today ? "Vencida · " : "Ativa · "}{formatCents(Number(preapproval.amount_cents))}<small>{preapproval.max_installments ? `Até ${preapproval.max_installments} parcelas · ` : ""}válida até {formatDay(preapproval.valid_until)}</small></p>}
          <ModalAction label={preapproval ? "Editar oferta" : "Conceder oferta"} title="Crédito pré-aprovado"><form action={grantPreapproval} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} /><label>Valor (R$)<input name="amount" inputMode="decimal" required placeholder="Ex.: 1.500,00" /></label><label>Máximo de parcelas<input name="max_installments" type="number" min={1} max={24} /></label><label>Válido até<input name="valid_until" type="date" required min={today} max={todayInBrazil(366)} /></label><label>Observação interna<input name="note" maxLength={300} /></label><PendingSubmit className="a2-button is-primary">Salvar oferta</PendingSubmit></form></ModalAction>
          {preapproval && <ConfirmAction action={revokePreapproval} hidden={{ id: preapproval.id, return_to: back }} label="Revogar oferta" warning="A oferta deixará de aparecer para loja e cliente." confirmLabel="Confirmo a revogação" />}
        </AdminPanel>
        <AdminPanel title="CPFs relacionados" description="A dívida vinculada aparece como alerta nas análises.">
          {query.vinculo && <AdminAlert tone="success">{query.vinculo === "removido" ? "Vínculo removido." : "Vínculo registrado."}</AdminAlert>}{query.erro?.startsWith("vinculo") && <AdminAlert tone="danger">{query.erro === "vinculo-duplicado" ? "Esses CPFs já estão vinculados." : "Não foi possível salvar ou remover o vínculo. Confira os dados e as permissões."}</AdminAlert>}
          {links.length ? <div className="cpf-profile-list">{links.map(item => <article className="cpf-profile-record" key={item.id}><div><Link href={cpfHref(item.other)}><strong>{formatCpf(item.other)}</strong></Link><small>Em aberto {formatCents(item.open)} · vencido {formatCents(item.overdue)}</small><small>{item.reason} · {formatDateTime(item.created_at)}</small></div>{canAdmin && <ConfirmAction action={unlinkCpf} hidden={{ id: item.id, cpf }} label="Desvincular" warning="Os CPFs deixarão de ser relacionados." confirmLabel="Confirmo" />}</article>)}</div> : <p className="cpf-profile-muted">Nenhum CPF relacionado.</p>}
          <ModalAction label="Vincular CPF" title="Relacionar outro CPF"><form action={linkCpf} className="cpf-profile-form"><input type="hidden" name="cpf" value={cpf} /><label>Outro CPF<input name="other_cpf" inputMode="numeric" required placeholder="000.000.000-00" /></label><label>Motivo<input name="reason" required minLength={3} maxLength={300} placeholder="Motivo da relação" /></label><PendingSubmit className="a2-button is-primary">Vincular CPF</PendingSubmit></form></ModalAction>
        </AdminPanel>
      </aside>
    </div>
  </AdminScreen>;
}
