import { updateCustomerReference } from "@/app/actions/customer-management";
import { ActionMenu } from "@/components/action-menu";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import Link from "next/link";
import { notFound } from "next/navigation";
import { linkCpf, unlinkCpf } from "@/app/actions/compliance";
import { ConfirmAction } from "@/components/confirm-action";
import { loadCpfLinks } from "@/lib/operator/customers";
import { ShieldAlert } from "lucide-react";
import { setCreditLimit } from "@/app/actions/improvements";
import { grantPreapproval, revokePreapproval } from "@/app/actions/preapprovals";
import { addOperatorCustomerNote, saveOperatorCustomerTags } from "@/app/actions/wave2";
import { deleteOperatorCustomerNote, updateOperatorCustomerNote } from "@/app/actions/operator-edits";
import { CustomerFile } from "@/components/customer-file";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

/** Read-only view of one CPF across every store: requests, sales, open balance and restrictions. */
export default async function CpfOverviewPage({ params, searchParams }: { params: Promise<{ cpf: string }>; searchParams: Promise<{ cadastro?: string; referencia?: string; limite?: string; preaprovado?: string; erro?: string; nota?: string; etiquetas?: string; vinculo?: string }> }) {
  const [{ cpf: raw }, query] = await Promise.all([params, searchParams]);
  const cpf = raw.replace(/\D/g, "");
  if (cpf.length !== 11) notFound();
  const { client, membership, user } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const [{ data: customers }, { data: restriction }, { data: limit }, { data: preapproval }] = await Promise.all([
    client.from("customers").select("id, store_id, full_name, phone, email, city, state, created_at, archived_at").eq("cpf", cpf),
    client.from("cpf_restrictions").select("reason, created_at").eq("cpf", cpf).is("removed_at", null).maybeSingle(),
    client.from("cpf_credit_limits").select("limit_cents, reason, set_at").eq("cpf", cpf).maybeSingle(),
    client.from("cpf_preapprovals").select("id, amount_cents, max_installments, valid_until, note, created_at").eq("cpf", cpf).is("revoked_at", null).maybeSingle(),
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
  const back = `/operador/cpf/${cpf}`;
  const canAdmin = operatorCan(membership.operator_role ?? "admin", "admin");
  const links = await loadCpfLinks(client, cpf);

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Ficha do cliente · todas as lojas</p><h1>{name}</h1><p>{formatCpf(cpf)}. A decisão de crédito continua manual em cada solicitação.</p></div></div>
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
    <nav className="action-tiles mb-3" aria-label="Ações rápidas do cliente">
      <Link href={`/operador/consultas?documento=${cpf}#consultar`}><b>Consultar CPF</b><span>Birô de crédito</span></Link>
      <Link href="#pre-aprovado"><b>Pré-aprovar</b><span>Oferta para comprar de novo</span></Link>
      <Link href="#notas"><b>Nova nota</b><span>Só a CredMaisPay vê</span></Link>
      <Link href={`/operador/restricoes?q=${cpf}`}><b>Restringir CPF</b><span>Lista de vigilância</span></Link>
      <Link href={`/operador/atendimentos?q=${cpf}&filtro=todos`}><b>Atendimentos</b><span>Pedidos feitos no app</span></Link>
    </nav>
    <CustomerFile client={client} customerIds={customerIds} area="operator" storeNames={storeName} />
    <div className="settings-columns mb-3 mt-3">
        <section className="detail-card" id="notas">
          <h2>Notas internas</h2><p>Só a CredMaisPay vê. Ex.: combinados, comportamento de pagamento, contexto.</p>
          <details open={query.erro === "nota"}><summary className="row-subtle-link">Escrever nota</summary><form action={addOperatorCustomerNote} className="decision-form"><input type="hidden" name="cpf" value={cpf} /><textarea name="body" rows={2} required maxLength={2000} placeholder="Escreva uma nota…" /><button className="button-secondary" type="submit">Adicionar nota</button></form></details>
          {(notes ?? []).length === 0 && <p className="status-explainer">Nenhuma nota ainda.</p>}
          <ol className="timeline mt-2">{(notes ?? []).map((note) => <li key={note.id}><small>{formatDateTime(note.created_at)}</small><span>{note.body}</span>
            {note.created_by === user.id && <div className="inline-actions">
              <details className="boleto-details"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Editar</summary>
                <form action={updateOperatorCustomerNote} className="boleto-form"><input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="id" value={note.id} /><textarea name="body" rows={2} required maxLength={2000} defaultValue={note.body} aria-label="Nota" /><button className="button-primary !min-h-9" type="submit">Salvar nota</button></form>
              </details>
              <ConfirmAction action={deleteOperatorCustomerNote} hidden={{ cpf, id: note.id }} label="Excluir" warning="A nota é apagada da ficha." confirmLabel="Confirmo a exclusão da nota" />
            </div>}
          </li>)}</ol>
        </section>
        <section className="detail-card">
          <h2>Etiquetas e contato</h2><p>Etiquetas para organizar e pedidos de “não perturbe” (a cobrança pelo sistema respeita).</p>
          {(tagRow?.tags ?? []).length > 0 && <p className="mt-2">{(tagRow?.tags ?? []).map((tag: string) => <span key={tag} className="tag-pill">{tag}</span>)}</p>}
          {blockedChannels.size > 0 && <p className="status-explainer">Não contatar: {[...blockedChannels].map(channel => channel === "all" ? "nenhum canal" : channel === "email" ? "e-mail" : "WhatsApp").join(", ")}</p>}
          <details open={query.erro === "etiquetas" || query.erro === "naocontatar"}><summary className="row-subtle-link">Editar etiquetas e contato</summary>
          <form action={saveOperatorCustomerTags} className="decision-form">
            <input type="hidden" name="cpf" value={cpf} />
            <div className="form-field"><label htmlFor="op-tags">Etiquetas (separe por vírgula)</label><input id="op-tags" name="tags" defaultValue={(tagRow?.tags ?? []).join(", ")} placeholder="ex.: bom pagador, ligar à tarde" /></div>
            <fieldset className="grid gap-1"><legend className="form-microcopy">Não contatar por</legend>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="whatsapp" defaultChecked={blockedChannels.has("whatsapp")} /> WhatsApp</label>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="email" defaultChecked={blockedChannels.has("email")} /> E-mail</label>
              <label className="cancel-confirm"><input type="checkbox" name="optout" value="all" defaultChecked={blockedChannels.has("all")} /> Nenhum canal</label>
            </fieldset>
            <div className="form-field"><label htmlFor="op-optout-reason">Motivo do pedido (opcional)</label><input id="op-optout-reason" name="optout_reason" maxLength={300} defaultValue={optouts?.[0]?.reason ?? ""} /></div>
            <button className="button-secondary" type="submit">Salvar etiquetas e contato</button>
          </form></details>
        </section>
    </div>
    <div className="settings-columns mb-3">
        <section className="detail-card">
          <h2>Cadastros</h2><p>Dados informados por cada loja.</p>
          <ol className="timeline">{(customers ?? []).map((row) => <li key={row.id}><strong>{storeName.get(row.store_id) ?? "Loja"}</strong><small>{formatDay(row.created_at.slice(0, 10))}</small><span>{row.phone} · {row.email} · {[row.city, row.state].filter(Boolean).join("/")}{row.archived_at ? " · arquivado na loja" : ""}</span>{canCredit && <CustomerManagementMenu id={row.id} archived={Boolean(row.archived_at)} operator/>}</li>)}</ol>
          {(references ?? []).length > 0 && <><h3 className="mt-3 text-sm font-semibold">Contatos de referência</h3><ul className="action-list">{(references ?? []).map((ref) => <li key={ref.id} className="action-item"><div className="min-w-0"><strong>{ref.name}</strong><small>{ref.relation} · {ref.phone}</small></div>{canCredit && <ActionMenu title="Ações da referência"><details><summary className="table-link disclosure-button">Editar referência</summary><form action={updateCustomerReference} className="decision-form"><input type="hidden" name="id" value={ref.id}/><input type="hidden" name="customer_id" value={ref.customer_id}/><label>Nome<input name="name" required minLength={2} maxLength={120} defaultValue={ref.name}/></label><label>Telefone com DDD<input name="phone" type="tel" required maxLength={18} defaultValue={ref.phone}/></label><label>Relação<select name="relation" defaultValue={ref.relation}>{[["familiar","Familiar"],["conjuge","Cônjuge"],["amigo","Amigo(a)"],["trabalho","Trabalho"],["vizinho","Vizinho(a)"],["outro","Outro"]].map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><button className="button-primary" type="submit">Salvar referência</button></form></details></ActionMenu>}</li>)}</ul></>}
        </section>
        <section className="detail-card">
          <h2>Limite de crédito manual</h2><p>Referência para a análise: o sistema avisa quando a proposta mais o saldo em aberto passam do limite. Não bloqueia.</p>
          {limit && <p className="status-explainer">Atual: {formatCents(Number(limit.limit_cents))}{limit.reason ? ` · ${limit.reason}` : ""} · definido em {formatDateTime(limit.set_at)}</p>}
          {canCredit ? <details open={query.erro === "limite"}><summary className="row-subtle-link">{limit ? "Alterar limite" : "Definir limite"}</summary><form action={setCreditLimit} className="decision-form">
            <input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} />
            <div className="form-field"><label htmlFor="limit">Limite (R$)</label><input id="limit" name="limit" inputMode="decimal" defaultValue={limit ? (Number(limit.limit_cents) / 100).toFixed(2).replace(".", ",") : ""} placeholder="Ex.: 2.000,00" /></div>
            <div className="form-field"><label htmlFor="limit-reason">Motivo (opcional)</label><input id="limit-reason" name="reason" maxLength={300} defaultValue={limit?.reason ?? ""} /></div>
            <div className="inline-actions"><button className="button-primary" type="submit">Salvar limite</button></div>
          </form></details> : <p className="status-explainer">Somente analistas e administradores definem limites.</p>}
          {canCredit && limit && <div className="mt-2"><ConfirmAction action={setCreditLimit} hidden={{ cpf, return_to: back, remove: "1" }} label="Remover limite" warning="O CPF fica sem limite manual: a análise deixa de avisar quando a proposta passa do valor." confirmLabel="Confirmo a remoção do limite" /></div>}
        </section>
    </div>
    <section className="detail-card mb-3" id="pre-aprovado">
      <h2>Crédito pré-aprovado</h2><p>Oferta para o cliente comprar de novo: a loja e o app do cliente mostram o valor. Não aprova nada sozinho; cada compra passa pela análise normal.</p>
      {preapproval && <p className="status-explainer">{preapproval.valid_until < today ? "Vencida: " : "Atual: "}até {formatCents(Number(preapproval.amount_cents))}{preapproval.max_installments ? ` em até ${preapproval.max_installments}x` : ""} · válida até {formatDay(preapproval.valid_until)}{preapproval.note ? ` · ${preapproval.note}` : ""} · concedida em {formatDateTime(preapproval.created_at)}</p>}
      {canCredit ? <details open={query.erro === "preaprovado"}><summary className="row-subtle-link">{preapproval ? "Substituir pré-aprovação" : "Conceder pré-aprovação"}</summary><form action={grantPreapproval} className="decision-form">
        <input type="hidden" name="cpf" value={cpf} /><input type="hidden" name="return_to" value={back} />
        <div className="form-field"><label htmlFor="pre-amount">Valor pré-aprovado (R$)</label><input id="pre-amount" name="amount" inputMode="decimal" required placeholder="Ex.: 1.500,00" /></div>
        <div className="form-field"><label htmlFor="pre-installments">Máximo de parcelas (opcional)</label><input id="pre-installments" name="max_installments" type="number" min={1} max={24} /></div>
        <div className="form-field"><label htmlFor="pre-until">Válido até</label><input id="pre-until" name="valid_until" type="date" required min={today} max={todayInBrazil(366)} /></div>
        <div className="form-field"><label htmlFor="pre-note">Observação interna (opcional)</label><input id="pre-note" name="note" maxLength={300} placeholder="Ex.: bom pagador, 2 compras quitadas" /></div>
        <div><button className="button-primary" type="submit">{preapproval ? "Substituir pré-aprovação" : "Conceder pré-aprovação"}</button></div>
      </form></details> : <p className="status-explainer">Somente analistas e administradores concedem pré-aprovação.</p>}
      {canCredit && preapproval && <div className="mt-2"><ConfirmAction action={revokePreapproval} hidden={{ id: preapproval.id, return_to: back }} label="Revogar pré-aprovação" warning="A loja e o cliente deixam de ver a oferta." confirmLabel="Confirmo a revogação" /></div>}
    </section>
    <section className="detail-card mb-3" id="mesma-pessoa">
      <h2>Mesma pessoa (outros CPFs)</h2><p>CPFs marcados pela equipe como da mesma pessoa. A dívida de um aparece na análise do outro; é um aviso, a decisão continua manual.</p>
      {query.vinculo && <p className="info-banner" role="status">{query.vinculo === "removido" ? "Vínculo removido." : "Vínculo registrado."}</p>}
      {query.erro?.startsWith("vinculo") && <p className="form-error" role="alert">{query.erro === "vinculo-duplicado" ? "Esses CPFs já estão vinculados." : query.erro === "vinculo-remover" ? "Não foi possível remover o vínculo. Atualize a página; só administradores desvinculam CPFs." : "Não foi possível salvar. Confira o CPF (11 dígitos, diferente deste) e o motivo (3 a 300 caracteres)."}</p>}
      {links.length === 0 ? <p className="status-explainer">Nenhum outro CPF vinculado.</p> : <ul className="action-list">{links.map((link) => <li key={link.id} className={`action-item ${link.overdue > 0 ? "is-danger" : ""}`}>
        <div className="min-w-0"><Link className="row-title" href={`/operador/cpf/${link.other}`}>CPF {formatCpf(link.other)}</Link>
          <small>Em aberto {formatCents(link.open)} · vencido {formatCents(link.overdue)} · {link.reason} · {formatDateTime(link.created_at)}</small></div>
        {canAdmin && <ConfirmAction action={unlinkCpf} hidden={{ id: link.id, cpf }} label="Desvincular" warning="Os dois CPFs deixam de ser tratados como a mesma pessoa." confirmLabel="Confirmo a remoção do vínculo" />}
      </li>)}</ul>}
      {canCredit && <details className="mt-2" open={Boolean(query.erro?.startsWith("vinculo"))}><summary className="row-subtle-link">Vincular outro CPF</summary><form action={linkCpf} className="decision-form mt-2">
        <input type="hidden" name="cpf" value={cpf} />
        <div className="form-field"><label htmlFor="link-cpf">Outro CPF da mesma pessoa</label><input id="link-cpf" name="other_cpf" inputMode="numeric" required placeholder="000.000.000-00" /></div>
        <div className="form-field"><label htmlFor="link-reason">Motivo</label><input id="link-reason" name="reason" required minLength={3} maxLength={300} placeholder="Ex.: mesmo telefone e endereço, documento conferido" /></div>
        <div><button className="button-secondary" type="submit">Vincular CPF</button></div>
      </form></details>}
    </section>
  </div>;
}
