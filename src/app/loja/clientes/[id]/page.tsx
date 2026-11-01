import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FilePlus2, MessageCircle, NotebookPen, Star, UserRound } from "lucide-react";
import { addStoreCustomerNote, saveStoreCustomerTags, setStoreCustomerNoteDone } from "@/app/actions/wave2";
import { CustomerFile } from "@/components/customer-file";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime, formatDay } from "@/lib/ui/labels";

const NOTE_KINDS: Record<string, string> = { nota: "Nota", ligacao: "Ligação", whatsapp: "WhatsApp", visita: "Visita à loja", retorno: "Retornar contato" };

/** Customer file for the store: registration, financial summary, purchases and history (this store only). */
export default async function StoreCustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nota?: string; etiquetas?: string; erro?: string }> }) {
  const { id } = await params;
  const query = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId } = await requireStore();
  const { data: customer } = await client.from("customers").select("id, full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_at")
    .eq("id", id).eq("store_id", storeId).maybeSingle();
  if (!customer) notFound();
  const [{ data: notes }, { data: tagRow }] = await Promise.all([
    client.from("store_customer_notes").select("id, kind, body, remind_on, done, created_at").eq("customer_id", id).order("created_at", { ascending: false }).limit(100),
    client.from("store_customer_tags").select("tags, favorite").eq("customer_id", id).maybeSingle(),
  ]);
  const phone = customer.phone.replace(/\D/g, "");

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Ficha do cliente</p><h1>{tagRow?.favorite ? <Star size={20} className="mr-1 inline fill-[#f5b301] text-[#f5b301]" /> : null}{customer.full_name}</h1><p>CPF {formatCpf(customer.cpf)} · cadastrado em {formatDay(customer.created_at.slice(0, 10))}</p></div>
      <div className="inline-actions">
        <Link href="/loja/clientes" className="button-secondary"><ArrowLeft size={14} /> Clientes</Link>
        {phone.length >= 10 && <a className="button-secondary" href={`https://wa.me/55${phone}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> WhatsApp</a>}
        <Link href={`/loja/solicitacoes/nova?cliente=${customer.id}`} className="button-primary"><FilePlus2 size={14} /> Nova solicitação</Link>
      </div>
    </div>
    <section className="detail-card mb-3">
      <h2><UserRound size={15} className="mr-1 inline" />Dados cadastrais</h2><p>Atualizados a cada nova solicitação.</p>
      <div className="detail-data-grid">
        <Data label="Telefone" value={customer.phone} /><Data label="E-mail" value={customer.email} />
        <Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} /><Data label="Profissão" value={customer.occupation ?? "—"} />
        <Data label="Renda informada" value={customer.monthly_income_cents == null ? "—" : formatCents(customer.monthly_income_cents)} />
        <Data label="Endereço" value={[customer.address_line, customer.address_number, customer.address_complement].filter(Boolean).join(", ")} />
        <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
        <Data label="CEP" value={customer.postal_code ? customer.postal_code.replace(/^(\d{5})(\d{3})$/, "$1-$2") : "—"} />
      </div>
    </section>
    {(query.nota || query.etiquetas) && <div className="info-banner" role="status">Ficha atualizada.</div>}
    {query.erro && <div className="form-error mb-3" role="alert">Não foi possível salvar. Confira o texto.</div>}
    <div className="settings-columns mb-3">
      <section className="detail-card">
        <h2><NotebookPen size={15} className="mr-1 inline" />Notas e contatos</h2><p>Registre ligações, visitas e combinados. Use “Retornar contato” com data para lembrar de chamar o cliente.</p>
        <form action={addStoreCustomerNote} className="decision-form">
          <input type="hidden" name="customer_id" value={customer.id} />
          <div className="form-grid"><div className="form-field"><label htmlFor="note-kind">Tipo</label><select id="note-kind" name="kind" defaultValue="nota">{Object.entries(NOTE_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
            <div className="form-field"><label htmlFor="note-remind">Lembrar em (opcional)</label><input id="note-remind" name="remind_on" type="date" /></div></div>
          <textarea name="body" rows={2} required maxLength={1000} placeholder="Ex.: cliente pediu para ligar depois das 18h" />
          <button className="button-secondary" type="submit">Salvar</button>
        </form>
        <ol className="timeline mt-2">{(notes ?? []).map((note) => <li key={note.id} className={note.done ? "opacity-60" : ""}><strong>{NOTE_KINDS[note.kind] ?? note.kind}</strong><small>{formatDateTime(note.created_at)}{note.remind_on ? ` · lembrar em ${formatDay(note.remind_on)}` : ""}</small><span>{note.body}</span>
          {note.remind_on && !note.done && <form action={setStoreCustomerNoteDone}><input type="hidden" name="id" value={note.id} /><input type="hidden" name="back" value={`/loja/clientes/${customer.id}`} /><button className="table-link" type="submit">Marcar como feito</button></form>}</li>)}</ol>
      </section>
      <section className="detail-card">
        <h2>Etiquetas</h2><p>Organize seus clientes (ex.: VIP, indicação, ótica infantil). Favoritos aparecem com estrela.</p>
        <form action={saveStoreCustomerTags} className="decision-form">
          <input type="hidden" name="customer_id" value={customer.id} />
          <div className="form-field"><label htmlFor="store-tags">Etiquetas (separe por vírgula)</label><input id="store-tags" name="tags" defaultValue={(tagRow?.tags ?? []).join(", ")} /></div>
          <label className="cancel-confirm"><input type="checkbox" name="favorite" value="yes" defaultChecked={Boolean(tagRow?.favorite)} /> Cliente favorito</label>
          <button className="button-secondary" type="submit">Salvar</button>
        </form>
        {(tagRow?.tags ?? []).length > 0 && <p className="mt-2">{(tagRow?.tags ?? []).map((tag: string) => <span key={tag} className="tag-pill">{tag}</span>)}</p>}
      </section>
    </div>
    <CustomerFile client={client} customerIds={[customer.id]} area="store" />
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
