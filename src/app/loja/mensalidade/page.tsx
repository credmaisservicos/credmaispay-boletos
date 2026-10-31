import { CheckCircle2, QrCode, ReceiptText } from "lucide-react";
import { createStoreFeeCharge } from "@/app/actions/fees";
import { CopyButton } from "@/components/copy-button";
import { ErrorNote } from "@/components/ui";
import { requireStore } from "@/lib/store/context";
import { FEE_STATUS, formatCents, formatDateTime, formatDay, formatMonth, isFutureInstant, todayInBrazil } from "@/lib/ui/labels";

const ERRORS: Record<string, string> = {
  "pix-not_configured": "A geração de Pix ainda não está ativa. Use o boleto informado pela CredMaisPay ou fale com a equipe.",
  "pix-failed": "Não foi possível gerar o Pix agora. Tente novamente em instantes.",
  "pix-not_open": "Esta mensalidade não está mais em aberto.",
};

/** Store view of the monthly fee CredMaisPay charges for using the system. */
export default async function StoreFeePage({ searchParams }: { searchParams: Promise<{ erro?: string; pix?: string }> }) {
  const { client, storeId } = await requireStore();
  const params = await searchParams;
  const today = todayInBrazil();
  const [{ data: fees, error }, { data: settings }] = await Promise.all([
    client.from("store_fees").select("id, reference_month, amount_cents, due_on, status, charge_id, pix_copy_paste, charge_expires_at, boleto_url, digitable_line, paid_at")
      .eq("store_id", storeId).order("reference_month", { ascending: false }).limit(36),
    client.from("platform_settings").select("monthly_fee_cents, monthly_fee_due_day").eq("singleton", true).maybeSingle(),
  ]);
  const open = (fees ?? []).filter((fee) => fee.status === "open");

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Mensalidade</h1><p>Uso do sistema CredMaisPay Boletos{settings ? `: ${formatCents(Number(settings.monthly_fee_cents))} por mês, com vencimento todo dia ${settings.monthly_fee_due_day}` : ""}.</p></div></div>
    {params.pix && <div className="info-banner">Pix gerado. Copie o código abaixo e pague pelo app do banco; a baixa é automática.</div>}
    {params.erro && ERRORS[params.erro] && <div className="form-error mb-4">{ERRORS[params.erro]}</div>}
    {error && <ErrorNote>Não foi possível carregar as mensalidades.</ErrorNote>}

    {open.length === 0 && !error && <section className="detail-card mb-3"><p className="sale-complete-note !m-0"><CheckCircle2 size={16} /> Nenhuma mensalidade em aberto.</p></section>}
    {open.map((fee) => {
      const overdue = fee.due_on < today;
      const pixActive = Boolean(fee.pix_copy_paste) && isFutureInstant(fee.charge_expires_at);
      return <section key={fee.id} className={`detail-card mb-3 ${overdue ? "fee-overdue" : "action-card"}`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2>Mensalidade de {formatMonth(fee.reference_month)}</h2><p className="mt-1.5 text-[11px] text-muted">{formatCents(Number(fee.amount_cents))} · vence em {formatDay(fee.due_on)}{overdue ? " · em atraso" : ""}</p></div>
          <span className={`status-pill ${overdue ? "status-declined" : "status-pending"}`}>{overdue ? "Em atraso" : "Em aberto"}</span>
        </div>
        <div className="fee-pay">
          {pixActive ? <div className="pix-box">
            <label htmlFor={`fee-pix-${fee.id}`}>Pix copia e cola</label>
            <textarea id={`fee-pix-${fee.id}`} readOnly value={fee.pix_copy_paste!} rows={3} />
            <div className="inline-actions"><CopyButton value={fee.pix_copy_paste!} label="Copiar código Pix" /><small className="text-muted">Válido até {formatDateTime(fee.charge_expires_at!)}</small></div>
          </div> : <form action={createStoreFeeCharge}>
            <input type="hidden" name="fee_id" value={fee.id} />
            <button className="button-primary" type="submit"><QrCode size={14} /> {fee.charge_id ? "Gerar novo Pix" : "Pagar com Pix"}</button>
          </form>}
          {fee.boleto_url && <p className="mt-2 text-[11px]"><a className="table-link" href={fee.boleto_url} target="_blank" rel="noreferrer"><ReceiptText size={12} className="mr-1 inline" />Abrir boleto</a>{fee.digitable_line ? <span className="ml-2 text-muted">{fee.digitable_line}</span> : null}</p>}
        </div>
      </section>;
    })}

    <section className="panel">
      <div className="panel-header"><div><h2>Histórico</h2><p>Últimos 36 meses</p></div><span className="count-pill">{fees?.length ?? 0}</span></div>
      {(fees ?? []).length === 0 && !error && <p className="empty-state">Nenhuma mensalidade gerada ainda. A primeira é do mês seguinte ao cadastro da loja.</p>}
      {(fees ?? []).length > 0 && <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[560px]">
        <thead><tr><th>Mês</th><th>Valor</th><th>Vencimento</th><th>Situação</th><th>Pago em</th></tr></thead>
        <tbody>{fees!.map((fee) => {
          const status = FEE_STATUS[fee.status] ?? { label: fee.status, tone: "status-review" };
          const overdue = fee.status === "open" && fee.due_on < today;
          return <tr key={fee.id}>
            <td className="capitalize">{formatMonth(fee.reference_month)}</td>
            <td className="font-bold">{formatCents(Number(fee.amount_cents))}</td>
            <td>{formatDay(fee.due_on)}</td>
            <td><span className={`status-pill ${overdue ? "status-declined" : status.tone}`}>{overdue ? "Em atraso" : status.label}</span></td>
            <td className="text-muted">{fee.paid_at ? formatDateTime(fee.paid_at) : "—"}</td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
  </div>;
}
