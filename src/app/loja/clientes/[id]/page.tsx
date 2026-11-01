import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FilePlus2, UserRound } from "lucide-react";
import { CustomerFile } from "@/components/customer-file";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDay } from "@/lib/ui/labels";

/** Customer file for the store: registration, financial summary, purchases and history (this store only). */
export default async function StoreCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId } = await requireStore();
  const { data: customer } = await client.from("customers").select("id, full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_at")
    .eq("id", id).eq("store_id", storeId).maybeSingle();
  if (!customer) notFound();

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Ficha do cliente</p><h1>{customer.full_name}</h1><p>CPF {formatCpf(customer.cpf)} · cadastrado em {formatDay(customer.created_at.slice(0, 10))}</p></div>
      <div className="inline-actions">
        <Link href="/loja/clientes" className="button-secondary"><ArrowLeft size={14} /> Clientes</Link>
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
    <CustomerFile client={client} customerIds={[customer.id]} area="store" />
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
