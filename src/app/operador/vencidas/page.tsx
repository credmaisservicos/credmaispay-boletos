import Link from "next/link";
import { getAnyConnectionState } from "@/lib/whatsapp/evolution";
import { effectiveDueOn, lateChargesCents, readCollectionPolicy } from "@/lib/billing/late-charges";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { parseUnitId } from "@/lib/store/active-unit.mjs";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { loadSaleContexts } from "@/lib/queries/billing";
import { selectByIds } from "@/lib/queries/batch";
import { queryText } from "@/lib/ui/search-params.mjs";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { positivePage } from "@/components/list-pagination";
import { Icon } from "@/components/op/icon";
import { loadOperatorListFilters } from "@/lib/operator/saved-list-filters";
import { OperatorListSavedFilters } from "@/components/operator/list-saved-filters";
import { CollectionProtoTable, type CollectionProtoInstallment, type CollectionProtoRow } from "@/components/op/collection-proto";
import { AdminHeading, AdminMetric, AdminMetrics } from "@/components/operator/admin-ui";

type OverdueItem = {
  id: string;
  store_id: string;
  sale_id: string;
  installment_number: number;
  due_on: string;
  amount_cents: number;
  boleto_url: string | null;
  written_off_at: string | null;
  late_days: number;
};
type Workbench = {
  items: OverdueItem[];
  total: number;
  total_count: number;
  total_cents: number;
  no_contact: number;
  promises_due: number;
  picked: OverdueItem | null;
};
const BUCKETS = [
  { key: "todas", min: 1, max: Infinity },
  { key: "ate-7", min: 1, max: 7 },
  { key: "8-30", min: 8, max: 30 },
  { key: "mais-30", min: 31, max: Infinity },
] as const;

export default async function OperatorOverduePage({
  searchParams,
}: {
  searchParams: Promise<{ faixa?: string; q?: string; loja?: string; abrir?: string; filtro_salvo?: string; pagina?: string }>;
}) {
  const { client, membership, user } = await requireOperator();
  const params = await searchParams;
  const today = todayInBrazil();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const rawQuery = queryText(params.q);
  const storeFilter = parseUnitId(params.loja) ?? "";
  const bucket = BUCKETS.find((item) => item.key === params.faixa) ?? BUCKETS[0];
  const page = positivePage(params.pagina);
  const pageSize = 50;
  const [{ data, error }, { data: stores }, { data: settings }, saved] = await Promise.all([
    client.rpc("operator_overdue_workbench", {
      p_query: rawQuery,
      p_store_id: storeFilter || null,
      p_min_days: bucket.min,
      p_max_days: Number.isFinite(bucket.max) ? bucket.max : null,
      p_page: page,
      p_selected: params.abrir ?? null,
    }),
    loadOperatorStoreOptions(client),
    client.rpc("collection_policy_calendar"),
    loadOperatorListFilters(client, "vencidas", user.id),
  ]);
  const result = data as Workbench | null;
  const items = result?.items ?? [];
  const storeName = new Map((stores ?? []).map((store) => [store.id, store.name]));
  const sales = await loadSaleContexts(
    client,
    items.map((item) => item.sale_id),
  );
  const customerIds = [...new Set([...sales.values()].flatMap((sale) => (sale.customerId ? [sale.customerId] : [])))];
  const { data: customerRows } = await selectByIds<{ id: string; phone: string | null }>(client, "customers", "id, phone", customerIds);
  const customerPhone = new Map((customerRows ?? []).map((row) => [row.id, row.phone ?? ""]));
  const contactRows = await selectByIds<{ sale_id: string; created_at: string; promised_on: string | null }>(
    client,
    "collection_contacts",
    "sale_id, created_at, promised_on",
    items.map((item) => item.sale_id),
    "sale_id",
  );
  const latestContact = new Map(contactRows.data.map((row) => [row.sale_id, row]));
  const protoRowsBySale = new Map<string, CollectionProtoRow>();
  for (const item of items) {
    const sale = sales.get(item.sale_id);
    const contact = latestContact.get(item.sale_id);
    const lateAmount =
      Number(item.amount_cents) +
      lateChargesCents(Number(item.amount_cents), item.due_on, today, readCollectionPolicy(settings, sale ?? null));
    const previous = protoRowsBySale.get(item.sale_id);
    if (previous) {
      previous.overdue_cents += lateAmount;
      previous.overdue_count += 1;
      previous.max_days_late = Math.max(previous.max_days_late, Number(item.late_days));
    } else {
      protoRowsBySale.set(item.sale_id, {
        sale_id: item.sale_id,
        application_id: sale?.applicationId ?? "",
        store_name: storeName.get(item.store_id) ?? "Loja",
        customer_name: sale?.customerName ?? "Cliente",
        phone: customerPhone.get(sale?.customerId ?? "") ?? "",
        overdue_cents: lateAmount,
        overdue_count: 1,
        max_days_late: Number(item.late_days),
        last_contact_at: contact?.created_at ?? null,
        promised_on: contact?.promised_on ?? null,
        broken_promise: false,
      });
    }
  }
  const protoRows = [...protoRowsBySale.values()];
  const protoBySale = new Map<string, CollectionProtoInstallment[]>();
  for (const item of items) {
    const installment = {
      id: item.id,
      sale_id: item.sale_id,
      installment_number: item.installment_number,
      contractual_due_on: item.due_on,
      due_on: effectiveDueOn(item.due_on, readCollectionPolicy(settings)),
      amount_cents: Number(item.amount_cents),
      boleto_url: item.boleto_url,
      digitable_line: null,
      written_off_at: item.written_off_at,
    };
    protoBySale.set(item.sale_id, [...(protoBySale.get(item.sale_id) ?? []), installment]);
  }
  const currentQuery = new URLSearchParams();
  if (rawQuery) currentQuery.set("q", rawQuery);
  if (storeFilter) currentQuery.set("loja", storeFilter);
  if (params.faixa && params.faixa !== "todas") currentQuery.set("faixa", params.faixa);
  if (page > 1) currentQuery.set("pagina", String(page));
  const q = currentQuery.toString() ? `?${currentQuery}` : "";
  const returnTo = `/operador/vencidas${q}`;
  const total = result?.total_cents ?? null;
  const noContact = result?.no_contact ?? null;
  const [{ count: activeAgreementCount, error: activeAgreementError }, { count: writtenOffCount, error: writtenOffError }] =
    await Promise.all([
      client.from("agreements").select("id", { count: "exact", head: true }).eq("status", "active"),
      client.from("installments").select("id", { count: "exact", head: true }).not("written_off_at", "is", null),
    ]);
  const overdueHref = (path: string) => `${path}${q}`;
  const pageHref = (target: number) => {
    const search = new URLSearchParams(currentQuery);
    if (target > 1) search.set("pagina", String(target));
    else search.delete("pagina");
    return `/operador/vencidas${search.toString() ? `?${search}` : ""}`;
  };
  const totalPages = Math.ceil(Number(result?.total_count ?? 0) / pageSize);
  const current = new URLSearchParams();
  if (rawQuery) current.set("q", rawQuery);
  if (storeFilter) current.set("loja", storeFilter);
  if (params.faixa && params.faixa !== "todas") current.set("faixa", params.faixa);
  const savedFilters =
    saved.error || (saved.data?.length ?? 0) > 0 || current.toString() ? (
      <OperatorListSavedFilters
        scope="vencidas"
        current={current.toString()}
        saved={saved}
        storeNames={storeName}
        searching={Boolean(rawQuery)}
        feedback={params.filtro_salvo}
      />
    ) : null;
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
          label="Para contatar hoje"
          value={error || noContact === null ? "—" : noContact}
          hint="clientes sem contato na carteira vencida"
        />
        <AdminMetric
          label="Em atraso"
          value={error || total === null ? "—" : formatCents(total)}
          hint={<>{result?.total_count ?? "—"} parcelas em atraso</>}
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
        rows={protoRows}
        bySale={protoBySale}
        today={today}
        returnTo={returnTo}
        openId={params.abrir}
        canSend={canFinance}
        whatsappOpen={(await getAnyConnectionState()) === "open"}
        emailReady={Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL)}
        updatedAmount={(item) =>
          Number(item.amount_cents) +
          lateChargesCents(Number(item.amount_cents), item.due_on, today, readCollectionPolicy(settings, sales.get(item.sale_id) ?? null))
        }
        reasonLabel={() => "Atrasada"}
        tabs={[
          { href: overdueHref("/operador/cobranca-hoje"), label: "Hoje" },
          { href: overdueHref("/operador/vencidas"), label: "Atrasados e acordos", count: result?.total_count ?? 0, active: true },
          { href: overdueHref("/operador/cobrancas"), label: "Todas as parcelas" },
        ]}
        searchValue={rawQuery}
        savedFilters={savedFilters}
      />
      {!error && totalPages > 1 && (
        <nav className="pagination" aria-label="Páginas de parcelas vencidas">
          <span>
            Página {page} de {totalPages}
          </span>
          {page > 1 && (
            <Link className="btn btn-sm" href={pageHref(page - 1)}>
              Anterior
            </Link>
          )}
          {page < totalPages && (
            <Link className="btn btn-sm" href={pageHref(page + 1)}>
              Próxima
            </Link>
          )}
        </nav>
      )}
    </>
  );
}
