import Link from "next/link";
import { sendCollectionToAll } from "@/app/actions/collection-send";
import { confirmAgreementProposal } from "@/app/actions/wave2";
import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { getAnyConnectionState } from "@/lib/whatsapp/evolution";
import { effectiveDueOn, lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { COLLECTION_REASONS, collectionReason, isCollectionReason } from "@/lib/operator/finance-view";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { selectByIds } from "@/lib/queries/batch";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { ConfirmAction } from "@/components/confirm-action";
import { OperatorCollectionFeedback } from "./operator-collection-interactions";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";
import { AdminHeading, AdminMetric, AdminMetrics, AdminPanel } from "@/components/operator/admin-ui";

type Row = CollectionProtoRow & { priority?: number };
type Installment = CollectionProtoInstallment;
type OfferRequest = {
  id: string;
  sale_id: string;
  installment_count: number;
  part_cents: number;
  total_cents: number;
  first_due_on: string;
  created_at: string;
  installment_ids: string[];
};

export default async function CollectionTodayPage({
  searchParams,
}: {
  searchParams: Promise<{
    cobranca?: string;
    via?: string;
    motivo?: string;
    enviadas?: string;
    total?: string;
    baixa?: string;
    erro?: string;
    acordo?: string;
    proposta?: string;
    contato?: string;
    razao?: string;
    loja?: string;
    q?: string;
    recorte?: string;
    abrir?: string;
  }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canSend = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const [{ data, error }, { data: policyRow }, { data: offerRows, count: offerCount }] = await Promise.all([
    client.rpc("collection_queue_today"),
    client.rpc("collection_policy_calendar"),
    client
      .from("agreement_proposals")
      .select("id, sale_id, installment_count, part_cents, total_cents, first_due_on, created_at, installment_ids", { count: "exact" })
      .eq("origin", "customer")
      .eq("status", "accepted")
      .order("created_at")
      .order("id")
      .limit(50),
  ]);
  const offers = (offerRows ?? []) as OfferRequest[];
  const { data: offerSales } = offers.length
    ? await client
        .from("sales")
        .select("id, application_id")
        .in(
          "id",
          offers.map((row) => row.sale_id),
        )
    : { data: [] as { id: string; application_id: string }[] };
  const { data: offerApps } = offerSales?.length
    ? await client
        .from("applications")
        .select("id, protocol, customer_id")
        .in(
          "id",
          offerSales.map((row) => row.application_id),
        )
    : { data: [] as { id: string; protocol: string; customer_id: string }[] };
  const { data: offerCustomers } = offerApps?.length
    ? await client
        .from("customers")
        .select("id, full_name")
        .in(
          "id",
          offerApps.map((row) => row.customer_id),
        )
    : { data: [] as { id: string; full_name: string }[] };
  const offerContext = (saleId: string) => {
    const sale = (offerSales ?? []).find((row) => row.id === saleId);
    const app = (offerApps ?? []).find((row) => row.id === sale?.application_id);
    return {
      applicationId: sale?.application_id ?? null,
      protocol: app?.protocol ?? "",
      name: (offerCustomers ?? []).find((row) => row.id === app?.customer_id)?.full_name ?? "Cliente",
    };
  };
  const rows = (data ?? []) as Row[];
  const reasonFilter = isCollectionReason(params.razao) ? params.razao : "";
  const contactFilter = params.recorte === "contatadas" || params.recorte === "sem-contato" ? params.recorte : "";
  const contacted = (row: Row) =>
    Boolean(
      row.last_contact_at &&
        new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(row.last_contact_at)) === today,
    );
  const rawQuery = queryText(params.q);
  const query = rawQuery.toLocaleLowerCase("pt-BR");
  const stores = [...new Set(rows.map((row) => row.store_name))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const storeFilter = stores.includes(params.loja ?? "") ? params.loja! : "";
  const scoped = rows.filter(
    (row) =>
      (!storeFilter || row.store_name === storeFilter) &&
      (!query || [row.customer_name, row.store_name].some((value) => value.toLocaleLowerCase("pt-BR").includes(query))),
  );
  const visible = scoped.filter(
    (row) =>
      (!reasonFilter || collectionReason(row, today) === reasonFilter) &&
      (!contactFilter || contacted(row) === (contactFilter === "contatadas")),
  );
  const visibleIds = visible.map((row) => row.sale_id);
  const batchCount = Math.min(40, rows.filter((row) => !contacted(row)).length);
  const [installmentResult, { data: rateRows }] = await Promise.all([
    visibleIds.length
      ? client
          .from("installments")
          .select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line")
          .in("sale_id", visibleIds)
          .not("status", "in", "(paid,cancelled)")
          .is("agreement_id", null)
          .lt("due_on", today)
          .order("due_on")
      : { data: [] as Installment[], error: null },
    selectByIds<{ id: string; late_fee_bps: number | null; late_interest_monthly_bps: number | null }>(
      client,
      "sales",
      "id, late_fee_bps, late_interest_monthly_bps",
      visibleIds,
    ),
  ]);
  const saleRates = new Map(rateRows.map((row) => [row.id, row]));
  const updatedAmount = (item: Installment) =>
    Number(item.amount_cents) +
    lateChargesCents(Number(item.amount_cents), item.due_on, today, readCollectionPolicy(policyRow, saleRates.get(item.sale_id) ?? null));
  const bySale = new Map<string, Installment[]>();
  const calendar = readCollectionPolicy(policyRow);
  for (const item of (installmentResult.data ?? []) as Installment[]) {
    const due = effectiveDueOn(item.due_on, calendar);
    if (due < today)
      bySale.set(item.sale_id, [...(bySale.get(item.sale_id) ?? []), { ...item, contractual_due_on: item.due_on, due_on: due }]);
  }
  const installmentsComplete =
    Boolean(policyRow) &&
    !installmentResult.error &&
    visible.every((row) => saleRates.has(row.sale_id) && (bySale.get(row.sale_id)?.length ?? 0) === Number(row.overdue_count));
  const whatsappState = await getAnyConnectionState();
  const emailReady = Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
  const returnTo = rawQuery ? `/operador/cobranca-hoje?q=${encodeURIComponent(rawQuery)}` : "/operador/cobranca-hoje";
  const total = visible.reduce((sum, row) => sum + Number(row.overdue_cents), 0);
  const [{ count: activeAgreementCount, error: activeAgreementError }, { count: writtenOffCount, error: writtenOffError }] =
    await Promise.all([
      client.from("agreements").select("id", { count: "exact", head: true }).eq("status", "active"),
      client.from("installments").select("id", { count: "exact", head: true }).not("written_off_at", "is", null),
    ]);
  const href = (path: string) => `${path}${rawQuery ? `?q=${encodeURIComponent(rawQuery)}` : ""}`;

  return (
    <OperatorCollectionFeedback>
      <AdminHeading
        title="Cobrança"
        description="Quem contatar agora, quem está atrasado ou em acordo, e todas as parcelas — numa tela só."
        actions={
          <details className="op-menu">
            <summary className="btn btn-sm">
              Mais <Icon name="chevD" size={13} />
            </summary>
            <div className="menu">
              <ConfirmAction
                action={sendCollectionToAll}
                hidden={{ return_to: returnTo, channel: "whatsapp" }}
                label="Enviar cobrança em lote"
                warning={`Envia WhatsApp para até ${batchCount} cliente${batchCount === 1 ? "" : "s"} sem contato hoje (limite de 40).`}
                confirmLabel="Confirmo o envio da cobrança em lote"
              />
              <Link href="/operador/financeiro">
                <Icon name="wallet" size={14} />
                Financeiro
              </Link>
            </div>
          </details>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Para contatar hoje"
          value={error ? "—" : `${visible.length} ${visible.length === 1 ? "cliente" : "clientes"}`}
          hint="vencendo hoje ou atrasados sem contato"
        />
        <AdminMetric
          label="Em atraso"
          value={error ? "—" : formatCents(total)}
          hint={
            <>
              {scoped.length} {scoped.length === 1 ? "cliente" : "clientes"} na fila filtrada
            </>
          }
          tone="risk"
        />
        <AdminMetric label="Em acordo" value={activeAgreementError ? "—" : (activeAgreementCount ?? 0)} hint="acordos ativos" />
        <div className="metric">
          <div className="m-label">Perdas registradas</div>
          <div className="m-value zero">{writtenOffError ? "—" : (writtenOffCount ?? 0)}</div>
          <div className="m-note">parcelas marcadas como perda</div>
        </div>
      </AdminMetrics>
      <CollectionProtoTable
        rows={visible}
        bySale={bySale}
        today={today}
        returnTo={returnTo}
        openId={params.abrir}
        canSend={canSend}
        whatsappOpen={whatsappState === "open"}
        emailReady={emailReady}
        updatedAmount={updatedAmount}
        reasonLabel={(row) => COLLECTION_REASONS[collectionReason(row, today)] ?? "Em cobrança"}
        tabs={[
          { href: href("/operador/cobranca-hoje"), label: "Hoje", count: visible.length, active: true },
          { href: href("/operador/vencidas"), label: "Atrasados e acordos" },
          { href: href("/operador/cobrancas"), label: "Todas as parcelas" },
        ]}
        searchValue={rawQuery}
      />
      {!installmentsComplete && !error && (
        <p className="small muted" role="status">
          Valores atualizados indisponíveis até a conferência de todas as parcelas.
        </p>
      )}
      {error && (
        <AdminPanel className="is-flush">
          <div className="empty">
            <h3>Não foi possível montar a fila de cobrança</h3>
            <p>Atualize a página para tentar novamente.</p>
          </div>
        </AdminPanel>
      )}
      {offers.length > 0 && (
        <section className="a2-panel is-pad" aria-labelledby="agreement-offers">
          <h2 id="agreement-offers" className="section-title">
            Pedidos de acordo
          </h2>
          <p className="small muted">Confira o valor e as parcelas antes de criar ou recusar cada acordo.</p>
          <div className="task-list">
            {offers.map((offer) => {
              const info = offerContext(offer.sale_id);
              return (
                <div className="task-row" key={offer.id}>
                  <div className="task-body">
                    <div className="task-title">{info.name}</div>
                    <div className="task-sub">
                      {formatCents(offer.total_cents)} · {offer.installment_count} parcelas de {formatCents(offer.part_cents)} · primeira em{" "}
                      {offer.first_due_on}
                    </div>
                  </div>
                  <div className="row-actions">
                    <ConfirmAction
                      action={confirmAgreementProposal}
                      hidden={{ id: offer.id, back: "/operador/cobranca-hoje" }}
                      label="Criar acordo"
                      warning={`Cria o acordo de ${formatCents(offer.total_cents)} em ${offer.installment_count} parcelas.`}
                      confirmLabel="Confirmo a criação deste acordo"
                    />
                    <ConfirmAction
                      action={withdrawAgreementProposal}
                      hidden={{ id: offer.id, return_to: returnTo, reason: "Pedido recusado pelo operador" }}
                      label="Recusar pedido"
                      warning="Recusa a proposta aceita pelo cliente e mantém as parcelas atuais."
                      confirmLabel="Confirmo a recusa deste pedido"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {offerCount != null && offerCount > 0 && (
        <span className="screen-reader-only">{offerCount} pedido(s) de acordo aguardam decisão.</span>
      )}
    </OperatorCollectionFeedback>
  );
}
