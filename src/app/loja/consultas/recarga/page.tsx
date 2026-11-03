import { QrCode } from "lucide-react";
import { createStoreCreditTopup } from "@/app/actions/bureau";
import { CopyButton } from "@/components/copy-button";
import { requireStoreCan } from "@/lib/store/context";
import { formatCents, formatDateTime, isFutureInstant } from "@/lib/ui/labels";

const ERRORS: Record<string, string> = {
  valor: "Informe um valor de R$ 50,00 a R$ 10.000,00.",
  invalid: "Informe um valor de R$ 50,00 a R$ 10.000,00.",
  not_configured: "A geração de Pix ainda não está ativa. Fale com a CredMaisPay.",
  failed: "Não foi possível gerar o Pix agora. Tente novamente em instantes.",
};

/** Store admin or finance adds balance by Pix; the bank confirmation credits it automatically. */
export default async function StoreBureauTopupPage({ searchParams }: { searchParams: Promise<{ erro?: string; pix?: string }> }) {
  const { client, storeId } = await requireStoreCan("financeiro");
  const params = await searchParams;
  const [{ data: balance }, { data: topups }] = await Promise.all([
    client.from("store_credit_balances").select("balance_cents").eq("store_id", storeId).maybeSingle(),
    client.from("store_credit_topups").select("id, amount_cents, status, pix_copy_paste, charge_expires_at, paid_at, created_at").eq("store_id", storeId).order("created_at", { ascending: false }).limit(20),
  ]);
  const open = (topups ?? []).filter((row) => row.status === "open" && row.pix_copy_paste && isFutureInstant(row.charge_expires_at));
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Consultas de crédito</p><h1>Recarregar saldo</h1><p>Saldo atual: <strong>{formatCents(Number(balance?.balance_cents ?? 0))}</strong>. Recarga mínima de R$ 50,00 por Pix; o saldo entra assim que o pagamento é confirmado.</p></div></div>
    {params.pix && <div className="info-banner" role="status">Pix gerado. Copie o código abaixo e pague pelo app do banco; o saldo entra automaticamente.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{ERRORS[params.erro] ?? ERRORS.failed}</div>}
    {open.map((row) => <section key={row.id} className="detail-card action-card mb-3">
      <h2>Recarga de {formatCents(Number(row.amount_cents))}</h2>
      <div className="pix-box">
        <label htmlFor={`topup-pix-${row.id}`}>Pix copia e cola</label>
        <textarea id={`topup-pix-${row.id}`} readOnly value={row.pix_copy_paste!} rows={3} />
        <div className="inline-actions"><CopyButton value={row.pix_copy_paste!} label="Copiar código Pix" /><small className="text-muted">Válido até {formatDateTime(row.charge_expires_at!)}</small></div>
      </div>
    </section>)}
    <section className="detail-card mb-3">
      <form action={createStoreCreditTopup} className="inline-actions !items-end">
        <div className="form-field"><label htmlFor="topup-amount">Valor da recarga (R$)</label><input id="topup-amount" name="amount" inputMode="decimal" required placeholder="100,00" defaultValue="100,00" /></div>
        <button className="button-primary" type="submit"><QrCode size={14} /> Gerar Pix</button>
      </form>
    </section>
    <section className="panel"><div className="panel-header"><div><h2>Recargas</h2><p>Últimas 20</p></div></div>
      {(topups ?? []).length === 0 ? <p className="empty-state">Nenhuma recarga ainda.</p> : <div className="overflow-x-auto px-3 pb-3"><table className="data-table min-w-[480px]">
        <thead><tr><th>Pedida em</th><th>Valor</th><th>Situação</th></tr></thead>
        <tbody>{topups!.map((row) => <tr key={row.id}>
          <td>{formatDateTime(row.created_at)}</td><td className="font-bold">{formatCents(Number(row.amount_cents))}</td>
          <td>{row.status === "paid" ? <span className="status-pill status-approved">Paga {row.paid_at ? formatDateTime(row.paid_at) : ""}</span>
            : isFutureInstant(row.charge_expires_at) ? <span className="status-pill status-pending">Aguardando pagamento</span> : <span className="status-pill status-review">Pix expirado</span>}</td>
        </tr>)}</tbody>
      </table></div>}
    </section>
  </div>;
}
