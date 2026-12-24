import Link from "next/link";
import { effectiveDueOn, readCollectionPolicy } from "@/lib/billing/late-charges";
import { getAnyConnectionState } from "@/lib/whatsapp/evolution";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadOperatorListFilters } from "@/lib/operator/saved-list-filters";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { loadSaleContexts } from "@/lib/queries/billing";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { BillingSavedFilters } from "./operator-billing-controls";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";
import { AdminHeading, AdminMetric, AdminMetrics } from "@/components/operator/admin-ui";

type Installment = {
  id: string;
  store_id: string;
  sale_id: string;
  installment_number: number;
  due_on: string;
  amount_cents: number;
  status: string;
  boleto_url: string | null;
  digitable_line: string | null;
  paid_method: string | null;
};
type Summary = { bucket: string; installment_count: number; amount_cents: number };

export default async function OperatorBillingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; loja?: string; pagina?: string; filtro_salvo?: string; abrir?: string }>;
}) {
  const { client, membership, user } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const rawQuery = queryText(params.q);
  const storeFilter = parseUnitId(params.loja) ?? "";
  const page = Math.max(1, Number(params.pagina) || 1);
  const current = new URLSearchParams();
  if (rawQuery) current.set("q", rawQuery);
  if (storeFilter) current.set("loja", storeFilter);
  if (page > 1) current.set("pagina", String(page));
  const returnTo = `/operador/cobrancas${current.toString() ? `?${current}` : ""}`;
  const [{ data: pageData, error: listError }, { data: stores }, saved, { data: summaryRows }, { data: policyRow }] = await Promise.all([
    client.rpc("operator_billing_installment_page", {
      p_today: today,
      p_store_id: storeFilter || null,
      p_day: null,
      p_filter: "todas",
      p_query: rawQuery,
      p_page: page,
    }),
    loadOperatorStoreOptions(client),
    loadOperatorListFilters(client, "cobrancas", user.id),
    client.rpc("billing_summary", { p_store_id: storeFilter || null }),
    client.rpc("collection_policy_calendar"),
  ]);
  const calendar = readCollectionPolicy(policyRow);
  const items = (pageData?.rows ?? []) as Installment[];
  const itemCount = Number(pageData?.total ?? 0);
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name as string]));
  const saleIds = [...new Set(items.map((item) => item.sale_id))];
  const [{ data: allOpenItems }, sales] = await Promise.all([
    saleIds.length
      ? client
          .from("installments")
          .select("id, sale_id, installment_number, due_on, amount_cents, boleto_url, digitable_line, status, paid_method")
          .in("sale_id", saleIds)
          .not("status", "in", "(paid,cancelled)")
          .order("installment_number")
      : { data: [] as Installment[] },
    loadSaleContexts(client, saleIds),
  ]);
  const customerIds = [...new Set([...sales.values()].flatMap((sale) => (sale.customerId ? [sale.customerId] : [])))];
  const { data: customerRows } = await client.from("customers").select("id, phone").in("id", customerIds);
  const customerPhone = new Map((customerRows ?? []).map((row) => [row.id, row.phone ?? ""]));
  const bySale = new Map<string, CollectionProtoInstallment[]>();
  for (const item of (allOpenItems ?? []) as Installment[]) {
    const list = bySale.get(item.sale_id) ?? [];
    list.push({
      id: item.id,
      sale_id: item.sale_id,
      installment_number: item.installment_number,
      contractual_due_on: item.due_on,
      due_on: effectiveDueOn(item.due_on, calendar),
      amount_cents: item.amount_cents,
      boleto_url: item.boleto_url,
      digitable_line: item.digitable_line,
      status: item.status,
      paid_method: item.paid_method,
    });
    bySale.set(item.sale_id, list);
  }
  const protoRows: CollectionProtoRow[] = [...bySale].map(([saleId, installments]) => {
    const item = items.find((candidate) => candidate.sale_id === saleId)!;
    const sale = sales.get(saleId);
    const openItems = installments.filter((candidate) => candidate.status !== "paid" && candidate.status !== "cancelled");
    const maxDays = Math.max(
      0,
      ...openItems.map((candidate) =>
        Math.max(0, Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${candidate.due_on}T12:00:00Z`)) / 86_400_000)),
      ),
    );
    return {
      sale_id: saleId,
      application_id: sale?.applicationId ?? "",
      store_name: storeName.get(item.store_id) ?? "Loja",
      customer_name: sale?.customerName ?? "Cliente",
      phone: customerPhone.get(sale?.customerId ?? "") ?? "",
      overdue_cents: installments.reduce((sum, candidate) => sum + Number(candidate.amount_cents), 0),
      overdue_count: installments.length,
      max_days_late: maxDays,
      last_contact_at: null,
      promised_on: null,
      broken_promise: false,
    };
  });
  const summary = new Map(
    ((summaryRows ?? []) as Summary[]).map((row) => [
      row.bucket,
      { count: Number(row.installment_count), cents: Number(row.amount_cents) },
    ]),
  );
  const all = summary.get("all");
  const overdue = summary.get("overdue");
  const savedFilters =
    saved.error || (saved.data?.length ?? 0) > 0 || current.toString() ? (
      <BillingSavedFilters
        current={current.toString()}
        saved={saved}
        storeNames={storeName}
        searching={Boolean(rawQuery)}
        feedback={params.filtro_salvo}
      />
    ) : null;
  const whatsappOpen = (await getAnyConnectionState()) === "open";
  const noBoleto = summary.get("no_boleto");
  const paid = summary.get("paid");
  return (
    <>
      <AdminHeading
        title="Cobrança"
        description="Quem contatar agora, quem está atrasado ou em acordo, e todas as parcelas — numa tela só, com a conversa no painel ao lado."
        actions={
          <>
            <Link className="btn" href="/operador/cobranca-hoje">
              <Icon name="calendar" size={15} />
              Cobrança de hoje
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Total de parcelas"
          value={listError || !all ? "—" : all.count}
          hint={listError || !all ? "Resumo indisponível" : formatCents(all.cents)}
        />
        <AdminMetric
          label="Vencidas"
          value={listError || !overdue ? "—" : overdue.count}
          hint={listError || !overdue ? "Resumo indisponível" : formatCents(overdue.cents)}
          tone="risk"
        />
        <AdminMetric
          label="Sem boleto"
          value={listError || !noBoleto ? "—" : noBoleto.count}
          hint={
            listError || !noBoleto ? "Resumo indisponível" : noBoleto.count === 0 ? "Nenhuma emissão pendente" : "Emita antes do vencimento"
          }
        />
        <AdminMetric
          label="Pagas"
          value={listError || !paid ? "—" : paid.count}
          hint={listError || !paid ? "Resumo indisponível" : formatCents(paid.cents)}
        />
      </AdminMetrics>
      <CollectionProtoTable
        rows={protoRows}
        bySale={bySale}
        today={today}
        returnTo={returnTo}
        openId={params.abrir}
        canSend={canFinance}
        whatsappOpen={whatsappOpen}
        emailReady={Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL)}
        updatedAmount={(item) => Number(item.amount_cents)}
        reasonLabel={() => "Todas as parcelas"}
        tabs={[
          { href: "/operador/cobranca-hoje", label: "Hoje" },
          { href: "/operador/vencidas", label: "Atrasados e acordos" },
          { href: "/operador/cobrancas", label: "Todas as parcelas", count: itemCount, active: true },
        ]}
        searchPlaceholder="Cliente, CPF ou loja"
        searchValue={rawQuery}
        savedFilters={savedFilters}
      />
    </>
  );
}
