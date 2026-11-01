import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FilePlus2, ReceiptText } from "lucide-react";
import { ApplicationStatus } from "@/components/ui";
import { frequencyLabel } from "@/lib/billing/payment-terms";
import { requireStore } from "@/lib/store/context";
import { formatCents, formatCpf, formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";

export default async function StoreCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId } = await requireStore();
  const [{ data: customer }, { data: applications }] = await Promise.all([
    client.from("customers").select("id, full_name, cpf, birth_date, phone, email, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, created_at")
      .eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("applications").select("id, protocol, status, proposed_sale_amount_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, sale_description, created_at")
      .eq("customer_id", id).eq("store_id", storeId).order("created_at", { ascending: false }).limit(100),
  ]);
  if (!customer) notFound();
  const applicationIds = (applications ?? []).map((application) => application.id);
  const { data: sales } = applicationIds.length
    ? await client.from("sales").select("id, application_id, installment_count, total_installments_cents").in("application_id", applicationIds)
    : { data: [] };
  const saleIds = (sales ?? []).map((sale) => sale.id);
  const { data: installments } = saleIds.length
    ? await client.from("installments").select("sale_id, amount_cents, status, due_on").in("sale_id", saleIds).limit(2000)
    : { data: [] };
  const today = todayInBrazil();
  const open = (installments ?? []).filter((item) => item.status !== "paid" && item.status !== "cancelled");
  const overdue = open.filter((item) => item.due_on < today);
  const sum = (items: { amount_cents: number }[]) => items.reduce((total, item) => total + item.amount_cents, 0);
  const nextDue = open.filter((item) => item.due_on >= today).map((item) => item.due_on).sort()[0];
  const saleByApplication = new Map((sales ?? []).map((sale) => [sale.application_id, sale]));

  return <div className="page-content">
    <div className="page-heading">
      <div><p className="eyebrow">Ficha do cliente</p><h1>{customer.full_name}</h1><p>CPF {formatCpf(customer.cpf)} · cliente desde {formatDay(customer.created_at.slice(0, 10))}</p></div>
      <div className="inline-actions">
        <Link href="/loja/clientes" className="button-secondary"><ArrowLeft size={14} /> Clientes</Link>
        <Link href={`/loja/solicitacoes/nova?cliente=${customer.id}`} className="button-primary"><FilePlus2 size={14} /> Nova solicitação</Link>
      </div>
    </div>

    <div className="detail-main">
      <div>
        <section className="detail-card">
          <h2>Solicitações e compras</h2><p>{applications?.length ?? 0} solicitação(ões) nesta loja.</p>
          {(applications ?? []).length === 0 && <p className="text-xs text-muted">Nenhuma solicitação ainda.</p>}
          {(applications ?? []).length > 0 && <div className="overflow-x-auto"><table className="data-table min-w-[560px]">
            <thead><tr><th>Protocolo</th><th>Proposta</th><th>Status</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
            <tbody>{applications!.map((application) => {
              const sale = saleByApplication.get(application.id);
              return <tr key={application.id}>
                <td><Link href={`/loja/solicitacoes/${application.id}`} className="row-title">{application.protocol}</Link><small>{application.sale_description || "Venda parcelada"} · {formatDateTime(application.created_at)}</small></td>
                <td><strong className="block">{formatCents(application.proposed_sale_amount_cents)}</strong><small>{application.proposed_installment_count} × {formatCents(application.proposed_installment_cents)} · {frequencyLabel(application.proposed_payment_frequency)}</small></td>
                <td><ApplicationStatus status={application.status} /></td>
                <td className="text-right">{sale ? <Link href={`/crediario/carnes/${sale.id}`} className="table-link"><ReceiptText size={12} className="mr-1 inline" />Carnê</Link> : null}</td>
              </tr>;
            })}</tbody>
          </table></div>}
        </section>
      </div>

      <aside className="side-stack">
        <section className="detail-card">
          <h2>Situação das parcelas</h2><p>Compras concluídas nesta loja. A cobrança é feita pela CredMaisPay.</p>
          <div className="detail-data-grid">
            <Data label="Em aberto" value={`${formatCents(sum(open))} · ${open.length} parcela(s)`} />
            <Data label="Vencidas" value={overdue.length ? `${formatCents(sum(overdue))} · ${overdue.length} parcela(s)` : "Nenhuma"} />
            <Data label="Próximo vencimento" value={nextDue ? formatDay(nextDue) : "—"} />
            <Data label="Compras" value={String(sales?.length ?? 0)} />
          </div>
        </section>
        <section className="detail-card">
          <h2>Dados cadastrais</h2><p>Atualizados a cada nova solicitação.</p>
          <div className="detail-data-grid">
            <Data label="Telefone" value={customer.phone} /><Data label="E-mail" value={customer.email} />
            <Data label="Nascimento" value={customer.birth_date ? formatDay(customer.birth_date) : "—"} /><Data label="Profissão" value={customer.occupation ?? "—"} />
            <Data label="Endereço" value={[customer.address_line, customer.address_number, customer.address_complement].filter(Boolean).join(", ")} />
            <Data label="Bairro / cidade" value={[customer.neighborhood, customer.city, customer.state].filter(Boolean).join(" · ")} />
            <Data label="Renda informada" value={customer.monthly_income_cents == null ? "—" : formatCents(customer.monthly_income_cents)} />
          </div>
        </section>
      </aside>
    </div>
  </div>;
}

function Data({ label, value }: { label: string; value: string }) {
  return <div className="data-item"><small>{label}</small><strong>{value || "—"}</strong></div>;
}
