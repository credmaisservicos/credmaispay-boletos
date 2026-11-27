import { ModalAction } from "@/components/modal-action";
import { maskPhone } from "@/lib/ui/masks";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { CustomerManagementMenu } from "@/components/customer-management-menu";
import { updateCustomerReference } from "@/app/actions/customer-management";
import { ActionMenu } from "@/components/action-menu";
import { storeCan } from "@/lib/store/permissions";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Calculator, Contact, FilePlus2, MessageCircle, NotebookPen, Phone, Sparkles, Star, UserRound, X } from "lucide-react";
import "./ficha.css";
import { addCustomerReference, deleteCustomerReference } from "@/app/actions/wave5";
import { deleteStoreCustomerNote, setStoreCustomerNoteDone, undoStoreCustomerNoteDone, updateStoreCustomerNote } from "@/app/actions/store-edits";
import { addStoreCustomerNote, updateStoreCustomerTag } from "@/app/actions/wave2";
import { MAX_CUSTOMER_TAGS } from "@/lib/store/customer-tags";
import { noteUndoRemaining } from "@/lib/store/note-undo";
import { PendingSubmit } from "@/components/pending-submit";
import { CustomerFile } from "@/components/customer-file";
import { StoreCrumb } from "@/components/store/store-crumb";
import { StoreCustomerNetworkTransfer } from "@/components/store/customer-network-transfer";
import { DUPLICATE_REVIEW_CAPABILITIES } from "@/lib/store/customer-duplicate-review";
import { sealQuery } from "@/lib/security/document-ref.mjs";
import { StoreToast } from "@/components/store/store-toast";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";

const CUSTOMER_LIST = "/loja/clientes";
const RETURN_FILTERS = ["q", "ref", "filtro", "bairro", "valor", "etiqueta", "pagina"] as const;

const RELATIONS: Record<string, string> = { familiar: "Familiar", conjuge: "Cônjuge", amigo: "Amigo(a)", trabalho: "Trabalho", vizinho: "Vizinho(a)", outro: "Outro" };
const TABS = [["resumo", "Resumo"], ["compras", "Compras"], ["contatos", "Contatos"], ["historico", "Histórico"]] as const;
const NOTE_KINDS: Record<string, string> = { nota: "Nota", ligacao: "Ligação", whatsapp: "WhatsApp", visita: "Visita à loja", retorno: "Retornar contato" };

/** Customer file for the store: registration, financial summary, purchases and history (this store only). */
export default async function StoreCustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string; nota?: string; etiquetas?: string; referencia?: string; cadastro?: string; erro?: string; voltar?: string; origem?: string; pagina?: string; desfazer?: string; versao?: string; transferencia?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const filters = new URLSearchParams();
  if (typeof query.voltar === "string" && query.voltar.length <= 1800) {
    const source = new URLSearchParams(query.voltar);
    for (const key of RETURN_FILTERS) {
      const value = source.get(key);
      if (value && value.length <= 150) filters.set(key, value);
    }
  }
  const returnQuery = sealQuery(CUSTOMER_LIST, filters) ?? filters.toString();
  const cameFromLate = query.origem === "atraso";
  const latePage = typeof query.pagina === "string" && /^\d{1,6}$/.test(query.pagina) ? Number(query.pagina) : 1;
  const returnHref = cameFromLate ? `/loja/cobrancas${latePage > 1 ? `?pagina=${latePage}` : ""}` : returnQuery ? `${CUSTOMER_LIST}?${returnQuery}` : CUSTOMER_LIST;
  const returnLabel = cameFromLate ? "Clientes em atraso" : "Clientes";
  const detailHref = (tab: string) => {
    const search = new URLSearchParams();
    if (tab !== "resumo") search.set("aba", tab);
    if (cameFromLate) {
      search.set("origem", "atraso");
      if (latePage > 1) search.set("pagina", String(latePage));
    } else if (returnQuery) search.set("voltar", returnQuery);
    return `${CUSTOMER_LIST}/${id}${search.size ? `?${search}` : ""}`;
  };
  const { client, storeId, storeName, user, membership } = await requireStoreCan("clientes_ler");
  const { data: customer, error: customerError } = await client.from("customers").select("id, full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_at, archived_at")
    .eq("id", id).eq("store_id", storeId).maybeSingle();
  if (customerError) return <div className="page-content ob-page cf-page">
    <header className="ob-hello"><div><StoreCrumb parent={returnLabel} href={returnHref}>Ficha</StoreCrumb><h1>Ficha do cliente</h1></div></header>
    <ErrorNote retry>Não foi possível carregar a ficha.</ErrorNote>
  </div>;
  if (!customer) notFound();
  const [{ data: notes, error: notesError }, { data: tagRow, error: tagsError }, { data: references, error: referencesError }] = await Promise.all([
    client.from("store_customer_notes").select("id, kind, body, remind_on, done, created_by, created_at, done_changed_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(100),
    client.from("store_customer_tags").select("tags, favorite").eq("customer_id", id).maybeSingle(),
    client.from("customer_references").select("id, name, phone, relation").eq("customer_id", id).order("created_at"),
  ]);
  const undoNote = query.nota === "feito" ? notes?.find((note) => note.id === query.desfazer && note.done && note.done_changed_at === query.versao
    && (note.created_by === user.id || membership.role === "store_admin")) : null;
  const undoMs = undoNote && typeof query.versao === "string" ? noteUndoRemaining(query.versao) : 0;
  const phone = customer.phone.replace(/\D/g, "");
  const tags: string[] = tagRow?.tags ?? [];

  const firstName = customer.full_name.split(" ")[0];
  const canSell = storeCan(membership, "propostas_criar");
  const canManage = storeCan(membership, "clientes_editar");
  const hasPhone = phone.length >= 10;
  // Ready message for the counter: opens the customer's chat with the text filled in; nothing is sent by the system.
  const greeting = `Olá, ${firstName}! Aqui é da ${storeName}. Tudo bem? Estou à disposição para o que precisar.`;
  // Tabs live in the URL (?aba=) so they render on the server and survive reloads; after saving a note or reference the file reopens on Contatos.
  const tab = TABS.some(([key]) => key === query.aba) ? query.aba! : query.nota || query.referencia || ["referencia", "nota", "nota-permissao"].includes(query.erro ?? "") ? "contatos" : "resumo";
  return <div className="page-content ob-page cf-page">
    <header className="ob-hello om-rise">
      <div className="min-w-0"><StoreCrumb parent={returnLabel} href={returnHref}>Ficha</StoreCrumb>
        <div className="cf-id"><span className="cf-avatar" aria-hidden="true">{customer.full_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join("").toUpperCase()}</span>
          <div className="min-w-0"><h1>{customer.full_name}</h1><p>CPF {hideCpf(customer.cpf)} · cadastro de {formatDay(customer.created_at.slice(0, 10))}{tagRow?.favorite && " · Favorito"}</p>{canSell && <details><summary className="row-subtle-link">Ver CPF completo</summary><p>{formatCpf(customer.cpf)}</p></details>}</div>
        </div>
      </div>
      <div className="ob-acts">
        {canSell && !customer.archived_at && <Link href={`/loja/solicitacoes/nova?cliente=${customer.id}`} className="ob-btn is-dark"><span className="ob-btn-icon"><FilePlus2 size={14} aria-hidden /></span> Nova solicitação</Link>}
        {canSell && !customer.archived_at && <Link href={`/loja/simulador?cliente=${customer.id}`} className="ob-btn"><Calculator size={16} aria-hidden /> Simular parcelas</Link>}
        {canManage && <CustomerManagementMenu id={customer.id} archived={Boolean(customer.archived_at)}/>}
        {DUPLICATE_REVIEW_CAPABILITIES.every(capability => storeCan(membership, capability)) && <Link className="ob-btn" href={`/loja/clientes/${customer.id}/duplicados`}>Pedir revisão de duplicados</Link>}
      </div></header>
    {customer.archived_at && <p className="info-banner" role="status">Cadastro arquivado. Se há saldo em aberto, o cliente continua nas listas operacionais e de atraso. Compras, dívidas e histórico permanecem disponíveis.</p>}
    <StoreToast message={query.nota === "feito" ? "Lembrete marcado como feito." : query.nota === "desfeito" ? "Lembrete restaurado." : query.nota === "reaberto" ? "Lembrete reaberto." : query.cadastro ? "Cadastro atualizado." : query.nota || query.etiquetas || query.referencia ? "Cliente atualizado." : null}
      durationMs={undoMs || undefined} action={undoNote && undoMs > 0 && <form action={undoStoreCustomerNoteDone}>
        <input type="hidden" name="id" value={undoNote.id} /><input type="hidden" name="customer_id" value={customer.id} />
        <input type="hidden" name="versao" value={undoNote.done_changed_at ?? ""} />
        <PendingSubmit className="button-secondary" pendingLabel="Desfazendo…">Desfazer</PendingSubmit>
      </form>} />
    {query.erro === "gestao" && <p className="form-error" role="alert">Não foi possível alterar o cadastro. Exclusão exige ausência de propostas, referências, notas e histórico de acesso.</p>}
    <nav className="ob-chips cf-tabs" aria-label="Seções da ficha">{TABS.map(([key, label]) => <Link key={key} className="ob-chip" href={detailHref(key)} aria-current={tab === key ? "page" : undefined} scroll={false}>{label}</Link>)}</nav>
    {query.erro && query.erro !== "gestao" && <div className="form-error mb-3" role="alert">{query.erro === "nota-desfazer" ? "O prazo para desfazer passou ou o lembrete já mudou. Confira a situação atual." : query.erro === "referencia" ? "Confira o nome e o telefone com DDD (até 5 referências)." : query.erro === "nota-permissao" ? "Não foi possível alterar a nota. Só quem escreveu ou o responsável da loja pode mudar." : query.erro === "etiquetas" ? `Não foi possível salvar a etiqueta. Use de 1 a 24 caracteres, até ${MAX_CUSTOMER_TAGS} por cliente.` : query.erro === "etiquetas-permissao" ? "Seu perfil não permite alterar etiquetas. Fale com o responsável da loja." : "Não foi possível salvar. Confira o texto."}</div>}
    {(tab === "resumo" || tab === "contatos") && <section className="ob-card cf-contact" aria-labelledby="customer-contact">
      <div><h2 id="customer-contact">Falar com {firstName}</h2>{hasPhone ? <strong className="cf-contact-number">{maskPhone(phone)}</strong> : <p className="ob-quiet">Sem celular válido no cadastro. {canManage ? "Use Ações para editar o cadastro." : "Peça a atualização à pessoa responsável pelos cadastros."}</p>}</div>
      {hasPhone && <div className="cf-contact-acts">
        <a className="ob-btn" href={`https://wa.me/55${phone}?text=${encodeURIComponent(greeting)}`} target="_blank" rel="noreferrer" aria-label={`Abrir WhatsApp de ${customer.full_name} com a mensagem pronta`}><MessageCircle size={16} aria-hidden /> WhatsApp</a>
        <a className="ob-btn" href={`tel:+55${phone}`} aria-label={`Ligar para ${customer.full_name}, ${maskPhone(phone)}`}><Phone size={16} aria-hidden /> Ligar</a>
        {canSell && !customer.archived_at && <a className="ob-btn" href={`https://wa.me/55${phone}?text=${encodeURIComponent(`Olá, ${firstName}! Aqui é da ${storeName}. Temos novidades na loja e você pode comprar no carnê de novo. Quer ver as opções? Uma nova proposta depende de análise.`)}`} target="_blank" rel="noreferrer"><Sparkles size={16} aria-hidden /> Convidar para recomprar</a>}
      </div>}
    </section>}
    {tab === "resumo" && <>
    <CustomerFile client={client} customerIds={[customer.id]} area="store" section="resumo" />
    {canManage && <StoreCustomerNetworkTransfer client={client} customerId={customer.id} outcome={query.transferencia} />}
    <details className="ob-card cf-registration">
      <summary className="disclosure-button"><UserRound size={15} className="mr-1 inline" aria-hidden /> Dados cadastrais</summary>
      {canManage && <p className="ob-quiet">Use Ações para editar o cadastro.</p>}
      <div className="detail-data-grid">
        <Data label="Telefone" value={customer.phone ? maskPhone(customer.phone) : customer.phone} /><Data label="E-mail" value={isLegacyImportedCustomerEmail(customer.cpf, customer.email) ? null : customer.email} />
        <Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} /><Data label="Profissão" value={customer.occupation ?? "—"} />
        <Data label="Renda informada" value={customer.monthly_income_cents == null ? "—" : formatCents(customer.monthly_income_cents)} />
        <Data label="Endereço" value={[customer.address_line, customer.address_number, customer.address_complement].filter(Boolean).join(", ")} />
        <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
        <Data label="CEP" value={customer.postal_code ? customer.postal_code.replace(/^(\d{5})(\d{3})$/, "$1-$2") : "—"} />
      </div>
    </details>
    {tagsError ? <ErrorNote retry>Não foi possível carregar as etiquetas.</ErrorNote> : <section className="ob-card" id="etiquetas">
        <div className="ob-head"><h2>Etiquetas</h2>{canManage && <form action={updateStoreCustomerTag}><input type="hidden" name="customer_id" value={customer.id} /><input type="hidden" name="action" value={tagRow?.favorite ? "unfavorite" : "favorite"} /><PendingSubmit className="ob-chip" aria-pressed={Boolean(tagRow?.favorite)}><Star size={14} aria-hidden className={tagRow?.favorite ? "fill-[#f5b301] text-[#f5b301]" : undefined} /> {tagRow?.favorite ? "Favorito" : "Marcar favorito"}</PendingSubmit></form>}</div>
        <p>Agrupe seus clientes (ex.: vip, indicação, ótica infantil). Cada etiqueta vira um filtro na lista de clientes. Até {MAX_CUSTOMER_TAGS} por cliente.</p>
        {tags.length > 0 ? <ul className="cf-tag-list" aria-label="Etiquetas do cliente">{tags.map((tag: string) => <li key={tag} className="cf-tag">
          <Link href={`/loja/clientes?etiqueta=${encodeURIComponent(tag)}`} aria-label={`Ver clientes com a etiqueta ${tag}`}>{tag}</Link>
          {canManage && <form action={updateStoreCustomerTag}><input type="hidden" name="customer_id" value={customer.id} /><input type="hidden" name="action" value="remove" /><input type="hidden" name="tag" value={tag} /><button type="submit" className="cf-tag-x" aria-label={`Remover etiqueta ${tag}`} title="Remover"><X size={14} aria-hidden /></button></form>}
        </li>)}</ul> : <p className="ob-quiet">Nenhuma etiqueta ainda.</p>}
        {canManage && tags.length < MAX_CUSTOMER_TAGS && <form action={updateStoreCustomerTag} className="target-form mt-2">
          <input type="hidden" name="customer_id" value={customer.id} /><input type="hidden" name="action" value="add" />
          <label className="store-filter-field" htmlFor="store-tag-new">Nova etiqueta<input id="store-tag-new" name="tag" required maxLength={24} placeholder="Ex.: indicação" autoComplete="off" /></label>
          <PendingSubmit className="button-secondary">Adicionar</PendingSubmit>
        </form>}
    </section>}
    </>}
    {tab === "compras" && <CustomerFile client={client} customerIds={[customer.id]} area="store" section="compras" />}
    {tab === "historico" && <CustomerFile client={client} customerIds={[customer.id]} area="store" section="historico" />}
    {tab === "contatos" && <>
      <section className="ob-card">
        <h2><NotebookPen size={15} className="mr-1 inline" />Notas e contatos</h2><p>Registre ligações, visitas e combinados. Use “Retornar contato” com data para lembrar de chamar o cliente.</p>
        <ModalAction label="Escrever nota ou lembrete" title="Escrever nota ou lembrete">
        <form action={addStoreCustomerNote} className="decision-form">
          <input type="hidden" name="customer_id" value={customer.id} />
          <div className="form-grid"><div className="form-field"><label htmlFor="note-kind">Tipo</label><select id="note-kind" name="kind" defaultValue="nota">{Object.entries(NOTE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
            <div className="form-field"><label htmlFor="note-remind">Lembrar em (opcional)</label><input id="note-remind" name="remind_on" type="date" /></div></div>
          <label htmlFor="customer-note-body">Nota sobre o cliente</label>
          <textarea id="customer-note-body" name="body" rows={2} required maxLength={1000} placeholder="Ex.: cliente pediu para ligar depois das 18h" />
          <PendingSubmit className="button-secondary">Salvar</PendingSubmit>
        </form></ModalAction>
        {notesError ? <ErrorNote retry>Não foi possível carregar as notas e lembretes.</ErrorNote> : !notes?.length && <p className="ob-quiet">Use “Escrever nota ou lembrete” para registrar o primeiro contato.</p>}
        {(notes ?? []).length > 0 && <ol className="timeline mt-2">{(notes ?? []).map((note) => <li key={note.id} className={note.done ? "opacity-60" : ""}><strong>{NOTE_KINDS[note.kind] ?? note.kind}</strong><small>{formatDateTime(note.created_at)}{note.remind_on ? ` · lembrar em ${formatDay(note.remind_on)}` : ""}{note.done ? " · feito" : ""}</small><span>{note.body}</span>
          {(note.created_by === user.id || membership.role === "store_admin") && <div className="inline-actions">
            {note.remind_on && <form action={setStoreCustomerNoteDone}><input type="hidden" name="id" value={note.id} /><input type="hidden" name="customer_id" value={customer.id} /><input type="hidden" name="done" value={note.done ? "no" : "yes"} /><PendingSubmit className="table-link whitespace-nowrap">{note.done ? "Reabrir" : "Marcar como feito"}</PendingSubmit></form>}
            <ModalAction label="Editar" title="Editar nota">
              <form action={updateStoreCustomerNote} className="decision-form mt-1">
                <input type="hidden" name="id" value={note.id} /><input type="hidden" name="customer_id" value={customer.id} />
                <div className="form-grid"><div className="form-field"><label htmlFor={`kind-${note.id}`}>Tipo</label><select id={`kind-${note.id}`} name="kind" defaultValue={note.kind}>{Object.entries(NOTE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
                  <div className="form-field"><label htmlFor={`remind-${note.id}`}>Lembrar em (opcional)</label><input id={`remind-${note.id}`} name="remind_on" type="date" defaultValue={note.remind_on ?? ""} /></div></div>
                <label htmlFor={`body-${note.id}`}>Texto da nota</label><textarea id={`body-${note.id}`} name="body" rows={2} required maxLength={1000} defaultValue={note.body} />
                <PendingSubmit className="button-secondary">Salvar</PendingSubmit>
              </form></ModalAction>
            <ModalAction label="Excluir" title="Excluir nota" tone="danger"><form action={deleteStoreCustomerNote}><input type="hidden" name="id" value={note.id} /><input type="hidden" name="customer_id" value={customer.id} /><PendingSubmit className="table-link">Confirmar exclusão</PendingSubmit></form></ModalAction>
          </div>}</li>)}</ol>}
      </section>
    <section className="ob-card mb-3">
      <h2><Contact size={15} className="mr-1 inline" />Contatos de referência</h2><p>Pessoas que conhecem o cliente, para quando o telefone dele não atender. Peça autorização ao cliente antes de anotar.</p>
      {referencesError ? <ErrorNote retry>Não foi possível carregar os contatos de referência.</ErrorNote> : !references?.length && <p className="ob-quiet">Nenhum contato de referência no cadastro.</p>}
      <ul className="action-list">{(references ?? []).map((ref) => <li key={ref.id} className="action-item"><div className="min-w-0"><strong>{ref.name}</strong><small>{RELATIONS[ref.relation] ?? ref.relation} · {ref.phone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3")}</small></div>
        {canManage && <ActionMenu title="Ações da referência"><details><summary className="table-link cursor-pointer disclosure-button">Editar referência</summary><form action={updateCustomerReference} className="decision-form"><input type="hidden" name="id" value={ref.id}/><input type="hidden" name="customer_id" value={customer.id}/><label>Nome<input name="name" defaultValue={ref.name} required minLength={2} maxLength={120}/></label><label>Telefone com DDD<input name="phone" defaultValue={ref.phone} required maxLength={18} type="tel"/></label><label>Relação<select name="relation" defaultValue={ref.relation}>{Object.entries(RELATIONS).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label><PendingSubmit className="button-primary">Salvar referência</PendingSubmit></form></details><details><summary className="table-link cursor-pointer disclosure-button">Remover</summary><form action={deleteCustomerReference}><input type="hidden" name="id" value={ref.id} /><input type="hidden" name="customer_id" value={customer.id} /><PendingSubmit className="table-link">Confirmar remoção</PendingSubmit></form></details></ActionMenu>}</li>)}</ul>
      {canManage && (references ?? []).length < 5 && <form action={addCustomerReference} className="target-form mt-2">
        <input type="hidden" name="customer_id" value={customer.id} />
        <label className="store-filter-field">Nome<input name="name" required minLength={2} maxLength={120} /></label>
        <label className="store-filter-field">Telefone com DDD<input name="phone" required type="tel" maxLength={16} /></label>
        <label className="store-filter-field">Relação<select name="relation" defaultValue="familiar">{Object.entries(RELATIONS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <PendingSubmit className="button-secondary">Adicionar referência</PendingSubmit>
      </form>}
    </section>
    </>}
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
