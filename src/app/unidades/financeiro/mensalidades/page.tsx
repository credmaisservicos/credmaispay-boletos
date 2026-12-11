import type { Metadata } from "next";
import Link from "next/link";
import { CopyButton } from "@/components/copy-button";
import { PageHeader } from "@/components/chronicle/page-header";
import { PendingSubmit } from "@/components/pending-submit";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import type { GroupedFeePayment } from "@/lib/bank/store-fee-batch";
import { networkCents } from "@/lib/store/units-summary.mjs";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { updateGroupedFeePayment } from "./actions";

export const metadata: Metadata = { title: "Mensalidades da rede · CredMaisPay" };

const PATH = "/unidades/financeiro/mensalidades";
const BACK = "/unidades/financeiro?categoria=mensalidades";
const MESSAGES: Record<string, string> = {
  ready: "Pix disponível para pagamento.",
  closed: "Cobrança encerrada. As mensalidades podem voltar a ser selecionadas.",
  paid: "Pagamento já confirmado.",
  unavailable: "A emissão de Pix está indisponível agora.",
  pending: "A confirmação ainda está pendente. Consulte novamente antes de gerar outro pagamento.",
  invalid: "Escolha de 2 a 50 mensalidades disponíveis ou atualize a página.",
};
type MonthlyFee = { id: string; store_name: string; reference_month: string; due_on: string; amount_cents: number };
type FeePage = { enabled: boolean; fees: MonthlyFee[]; fee_count: number; fee_total_cents: string; batches: GroupedFeePayment[] };

export default async function NetworkMonthlyFeesPage({ searchParams }: PageProps<"/unidades/financeiro/mensalidades">) {
  const [{ client }, params] = await Promise.all([requireRole(["store_admin"]), searchParams]);
  const rawPage = typeof params.pagina === "string" ? Number(params.pagina) : 1;
  const page = Number.isInteger(rawPage) && rawPage > 0 && rawPage <= 100_000 ? rawPage : 1;
  const { data, error } = await client.rpc("store_network_fee_pix_page", { p_page: page });
  const result = data as FeePage | null;
  const feedback = typeof params.resultado === "string" && Object.hasOwn(MESSAGES, params.resultado) ? MESSAGES[params.resultado] : null;

  return <div className="chronicle-page units-main">
    <PageHeader title="Mensalidades da rede" description="Acompanhe as cobranças das unidades e selecione as mensalidades para pagar juntas."
      actions={<Link className="chronicle-button" href={BACK}>Financeiro da rede</Link>} />
    {!result && (error?.code === "42501"
      ? <p className="info-banner">O Pix conjunto está indisponível para esta rede.</p>
      : <p className="panel-error" role="alert">Não foi possível carregar as mensalidades. <RetryButton /></p>)}
    {feedback && <p className="info-banner" role="status">{feedback}</p>}
    {result && result.batches.length > 0 && <section className="units-panel" aria-labelledby="fee-payments">
      <h2 id="fee-payments">Pagamentos em aberto</h2>
      <ul className="units-list">{result.batches.map((batch) => <li key={batch.id}>
        <div><strong>{networkCents(String(batch.amount_cents))}</strong><p>{batch.fee_count} mensalidades</p>
          <p>{batch.copy_paste && batch.expires_at ? "Código disponível até " + formatDateTime(batch.expires_at)
            : batch.state === "issued" ? "Código expirado. Encerre a cobrança para selecionar as mensalidades novamente."
              : "Emissão aguardando confirmação do Asaas."}</p>
        </div>
        <form action={updateGroupedFeePayment} className="inline-actions">
          <input type="hidden" name="batch" value={batch.id} />
          {batch.copy_paste && <CopyButton value={batch.copy_paste} label="Copiar Pix copia e cola" />}
          {batch.state === "reserved" && <PendingSubmit className="button-secondary" name="operation" value="resume" pendingLabel="Consultando…">Consultar emissão</PendingSubmit>}
          <PendingSubmit className="button-secondary" name="operation" value="close" pendingLabel="Encerrando…">Encerrar cobrança</PendingSubmit>
        </form>
      </li>)}</ul>
    </section>}
    {result?.enabled && <section className="units-panel network-fee-selection" aria-labelledby="available-fees">
      <h2 id="available-fees">Mensalidades disponíveis</h2>
      <p>{result.fee_count} em aberto · {networkCents(result.fee_total_cents)}</p>
      {result.fees.length > 0 && <form action={updateGroupedFeePayment}>
        <fieldset>
          <legend>Selecione de 2 a 50 mensalidades desta página para gerar um Pix.</legend>
          <ul className="units-list">{result.fees.map((fee) => <li key={fee.id}>
            <label className="inline-actions">
              <input type="checkbox" name="fees" value={fee.id} />
              <span>{fee.store_name} · {fee.reference_month.slice(0, 7).split("-").reverse().join("/")} · vence em {formatDay(fee.due_on)}</span>
              <strong>{networkCents(String(fee.amount_cents))}</strong>
            </label>
          </li>)}</ul>
        </fieldset>
        <PendingSubmit className="button-primary" name="operation" value="issue" pendingLabel="Gerando Pix…" disabled={result.fees.length < 2}>Gerar Pix conjunto</PendingSubmit>
      </form>}
      {result.fee_count > 50 && <nav className="unit-periods" aria-label="Páginas de mensalidades">
        {page > 1 && <Link className="unit-period" href={PATH + "?pagina=" + (page - 1)}>Anterior</Link>}
        {page * 50 < result.fee_count && <Link className="unit-period" href={PATH + "?pagina=" + (page + 1)}>Próxima</Link>}
      </nav>}
    </section>}
  </div>;
}
