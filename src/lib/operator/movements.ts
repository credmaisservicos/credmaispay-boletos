import "server-only";

import { requireOperatorPermission } from "@/lib/operator/context";
import { ASAAS_POSTED_OUTCOMES } from "@/lib/operator/reconciliation";
import { operatorMonthRange } from "@/lib/operator-modules";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { Tables } from "@/lib/supabase/database.types";
import { queryText } from "@/lib/ui/search-params.mjs";

export const MOVEMENTS_PAGE_SIZE = 50;
export const MOVEMENTS_PATH = "/operador/movimentacoes";
export const MOVEMENT_VIEWS = {
  recebimentos: { label: "Recebimentos Asaas", basis: "Data em que o recebimento foi registrado no sistema. O valor líquido já desconta a tarifa." },
  cobrancas: { label: "Emissões de cobrança", basis: "Data em que a cobrança foi registrada. O valor é o da emissão." },
  "baixas-asaas": { label: "Baixas Asaas", basis: "Data em que o evento interno foi processado. O valor é o recebido no evento que gerou a baixa." },
  baixas: { label: "Baixas de parcelas", basis: "Data da baixa em parcelas que constam como pagas. O histórico de correções fica na Auditoria." },
  transferencias: { label: "Transferências concluídas", basis: "Data de conclusão registrada no sistema." },
  tarifas: { label: "Tarifas de transferência", basis: "Data em que a tarifa da transferência foi registrada. Tarifas de cobrança aparecem em Recebimentos Asaas." },
  revisoes: { label: "Estornos e contestações", basis: "Data de registro do evento recebido do Asaas. A resolução pode ser conferida na Conciliação." },
} as const;

type MovementView = keyof typeof MOVEMENT_VIEWS;
export type MovementFilters = { view: MovementView; month: string; reference: string; page: number; byReference?: boolean };
type Params = Record<string, string | string[] | undefined>;
type ApplicationReference = { application_id: string } | { application_id: string }[] | null;

function linkedApplication(sale: ApplicationReference | undefined) {
  return (Array.isArray(sale) ? sale[0] : sale)?.application_id;
}

type MovementRow = { key: string; date: string; label: string; reference: string; value: number | null; fee?: number; net?: number; href?: string; action?: string };

export function movementFilters(query: Params, currentMonth: string): MovementFilters {
  const view = queryText(query.tipo);
  const month = queryText(query.mes);
  const rawReference = typeof query.referencia === "string" ? query.referencia.trim() : "";
  const reference = /^(?=.*[A-Za-z_-])[A-Za-z0-9_:-]{1,140}$/.test(rawReference) ? rawReference : "";
  const page = Number(queryText(query.pagina, 7));
  return {
    view: Object.hasOwn(MOVEMENT_VIEWS, view) ? view as MovementView : "recebimentos",
    month: operatorMonthRange(month) && month >= "2020-01" && month <= currentMonth ? month : currentMonth,
    reference,
    byReference: query.escopo === "referencia" && Boolean(reference),
    page: Number.isSafeInteger(page) && page > 0 && page <= 1_000_000 ? page : 1,
  };
}

export function movementHref(filters: MovementFilters) {
  const params = new URLSearchParams({ tipo: filters.view, mes: filters.month });
  if (filters.reference) {
    params.set("referencia", filters.reference);
    if (filters.byReference) params.set("escopo", "referencia");
  }
  if (filters.page > 1) params.set("pagina", String(filters.page));
  return `${MOVEMENTS_PATH}?${params}`;
}

const POSTED_LABELS: Record<string, string> = {
  installment_paid: "Parcela baixada", entry_paid: "Entrada baixada", fee_paid: "Mensalidade ou adesão baixada",
  topup_paid: "Recarga confirmada", payoff_paid: "Quitação baixada",
  agreement_installment_paid: "Parcela de acordo baixada", bundle_paid: "Lote baixado",
};
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const CHARGE_LABELS: Record<string, string> = {
  installment: "Parcela", agreement_installment: "Parcela de acordo", entry: "Entrada", fee: "Mensalidade ou adesão",
  topup: "Recarga", payoff: "Quitação", bundle: "Pagamento em lote",
};
const REVIEW_LABELS: Record<string, string> = {
  "asaas:PAYMENT_REFUNDED": "Estorno comunicado",
  "asaas:PAYMENT_PARTIALLY_REFUNDED": "Estorno parcial comunicado",
  "asaas:PAYMENT_REFUND_IN_PROGRESS": "Estorno em andamento",
  "asaas:PAYMENT_DELETED": "Cobrança removida",
  "asaas:PAYMENT_RECEIVED_IN_CASH_UNDONE": "Baixa revertida pelo Asaas",
  "asaas:PAYMENT_CHARGEBACK_REQUESTED": "Contestação solicitada",
  "asaas:PAYMENT_CHARGEBACK_DISPUTE": "Contestação em disputa",
  "asaas:PAYMENT_AWAITING_CHARGEBACK_REVERSAL": "Disputa ganha, aguardando repasse da adquirente",
};

function productionReference(value: string) {
  return value.startsWith("asaas:production:") ? value.slice("asaas:production:".length) : value;
}

export async function readOperatorMovements(filters: MovementFilters, protocol: string) {
  const { client } = await requireOperatorPermission("finance");
  const empty = { rows: [] as MovementRow[], count: 0, purchaseId: null as string | null, protocolError: false };
  if (await isPreviewMode()) return { ...empty, status: "preview" as const };
  const admin = createSupabaseAdminClient();
  const period = operatorMonthRange(filters.month);
  if (!admin || !period) return { ...empty, status: "unavailable" as const };

  const { page, reference, view } = filters;
  const rawReference = productionReference(reference);
  const first = (page - 1) * MOVEMENTS_PAGE_SIZE;
  const last = first + MOVEMENTS_PAGE_SIZE - 1;
  const acrossMonths = Boolean(reference && filters.byReference);
  const from = acrossMonths ? "2020-01-01T00:00:00-03:00" : `${period.from}T00:00:00-03:00`;
  const to = acrossMonths ? "9999-12-30T23:59:59-03:00" : `${period.to}T23:59:59.999999-03:00`;
  const link = (target: MovementView, ref: string) => movementHref({ ...filters, view: target, reference: ref, page: 1, byReference: true });
  const purchaseSearch = protocol ? client.from("applications").select("id").eq("protocol", protocol).maybeSingle() : Promise.resolve({ data: null, error: null });

  async function read(): Promise<{ rows: MovementRow[]; count: number | null; error: unknown }> {
    switch (view) {
      case "recebimentos": {
        let query = admin!.from("asaas_receipts").select("payment_id,gross_cents,fee_cents,net_cents,received_at", { count: "exact" }).eq("environment", "production");
        if (reference) query = query.eq("payment_id", rawReference);
        const { data, count, error } = await query.gte("received_at", from).lte("received_at", to).order("received_at", { ascending: false }).order("payment_id").range(first, last);
        return { count, error, rows: ((data ?? []) as Tables<"asaas_receipts">[]).map((row) => ({ key: row.payment_id, date: row.received_at, label: "Recebimento registrado", reference: row.payment_id, value: Number(row.gross_cents), fee: Number(row.fee_cents), net: Number(row.net_cents), href: link("cobrancas", row.payment_id), action: "Buscar emissão" })) };
      }
      case "cobrancas": {
        let query = client.from("bank_charge_history").select("charge_id,target_kind,target_id,store_id,amount_cents,created_at", { count: "exact" }).not("charge_id", "like", "asaas:sandbox:%");
        if (reference) query = query.in("charge_id", [rawReference, `asaas:production:${rawReference}`]);
        const { data, count, error } = await query.gte("created_at", from).lte("created_at", to).order("created_at", { ascending: false }).order("charge_id").range(first, last);
        const charges = error ? [] : (data ?? []) as Tables<"bank_charge_history">[];
        const ids = (kind: string) => [...new Set(charges.filter((row) => row.target_kind === kind).map((row) => row.target_id))];
        const destinations = new Map<string, string>();
        let destinationError: unknown = null;
        const sources = [
          ["entry", "sales", "id,application_id"],
          ["installment", "installments", "id,sales(application_id)"],
          ["agreement_installment", "agreement_installments", "id,agreements(sales(application_id))"],
          ["payoff", "sale_payoffs", "id,sales(application_id)"],
          ["bundle", "installment_bundles", "id,sales(application_id)"],
        ] as const;
        type SaleDestination = { id: string; application_id?: string; sales?: ApplicationReference; agreements?: { sales?: ApplicationReference } | null };
        await Promise.all(sources.map(async ([kind, table, columns]) => {
          const targetIds = ids(kind);
          if (!targetIds.length) return;
          const matches = await client.from(table).select(columns).in("id", targetIds);
          if (matches.error) {
            destinationError ??= matches.error;
            return;
          }
          for (const match of (matches.data ?? []) as unknown as SaleDestination[]) {
            const id = match.application_id ?? linkedApplication(match.sales) ?? linkedApplication(match.agreements?.sales);
            if (id) destinations.set(`${kind}:${match.id}`, id);
          }
        }));
        return { count, error: error ?? destinationError, rows: charges.map((row) => {
          const application = destinations.get(`${row.target_kind}:${row.target_id}`);
          return { key: row.charge_id, date: row.created_at, label: Object.hasOwn(CHARGE_LABELS, row.target_kind) ? CHARGE_LABELS[row.target_kind] : "Cobrança", reference: row.charge_id, value: Number(row.amount_cents), href: application ? `/operador/solicitacoes/${application}` : `/operador/lojas/${row.store_id}`, action: application ? "Abrir solicitação" : "Abrir loja" };
        }) };
      }
      case "baixas": {
        let query = client.from("installments").select("id,store_id,paid_at,paid_amount_cents,amount_cents,paid_method,provider_charge_id,sales(application_id)", { count: "exact" }).eq("status", "paid");
        if (reference) query = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reference)
          ? query.eq("id", reference) : query.in("provider_charge_id", [rawReference, `asaas:production:${rawReference}`]);
        const { data, count, error } = await query.gte("paid_at", from).lte("paid_at", to).order("paid_at", { ascending: false }).order("id").range(first, last);
        type Installment = Pick<Tables<"installments">, "id" | "store_id" | "paid_amount_cents" | "amount_cents" | "paid_method" | "provider_charge_id"> & { paid_at: string; sales: ApplicationReference };
        return { count, error, rows: ((data ?? []) as Installment[]).map((row) => {
          const application = linkedApplication(row.sales);
          return { key: row.id, date: row.paid_at, label: row.paid_method === "manual" ? "Baixa manual" : "Parcela paga", reference: row.provider_charge_id ?? row.id, value: Number(row.paid_amount_cents ?? row.amount_cents), href: application ? `/operador/solicitacoes/${application}` : `/operador/lojas/${row.store_id}`, action: application ? "Abrir solicitação" : "Abrir loja" };
        }) };
      }
      case "baixas-asaas": {
        let query = admin!.from("provider_webhook_events").select("id,charge_id,outcome,amount_cents,processed_at", { count: "exact" })
          .eq("provider", "asaas").like("charge_id", "asaas:production:%").in("outcome", ASAAS_POSTED_OUTCOMES);
        if (reference) query = query.eq("charge_id", `asaas:production:${rawReference}`);
        const { data, count, error } = await query.gte("processed_at", from).lte("processed_at", to).order("processed_at", { ascending: false }).order("id").range(first, last);
        return { count, error, rows: (data ?? []).map((row) => ({
          key: row.id, date: row.processed_at!, reference: row.charge_id!, label: POSTED_LABELS[row.outcome ?? ""] ?? "Baixa Asaas",
          value: row.amount_cents == null ? null : Number(row.amount_cents), href: link("cobrancas", row.charge_id!), action: "Buscar emissão",
        })) };
      }
      case "transferencias": {
        let query = client.from("store_payouts").select("id,store_id,amount_cents,completed_at,provider_transfer_id,sales(application_id)", { count: "exact" }).eq("status", "completed");
        if (reference) {
          if (reference === rawReference && UUID.test(reference)) {
            query = query.or(`id.eq.${reference},batch_id.eq.${reference}`);
          } else {
            const refs = [rawReference, `asaas:production:${rawReference}`];
            const batches = await client.from("store_payout_batches").select("id").in("provider_transfer_id", refs);
            if (batches.error) return { rows: [], count: null, error: batches.error };
            const ids = (batches.data ?? []).map((batch) => batch.id).filter((id) => UUID.test(id));
            query = ids.length ? query.or(`provider_transfer_id.in.(${refs.join(",")}),batch_id.in.(${ids.join(",")})`) : query.in("provider_transfer_id", refs);
          }
        }
        const { data, count, error } = await query.gte("completed_at", from).lte("completed_at", to).order("completed_at", { ascending: false }).order("id").range(first, last);
        type Transfer = { id: string; completed_at: string; amount_cents: number; provider_transfer_id: string | null; store_id: string; sales: ApplicationReference };
        return { count, error, rows: ((data ?? []) as Transfer[]).map((row) => {
          const application = linkedApplication(row.sales);
          return { key: row.id, date: row.completed_at, label: "Transferência concluída", reference: row.provider_transfer_id ?? row.id, value: Number(row.amount_cents), href: application ? `/operador/solicitacoes/${application}` : `/operador/lojas/${row.store_id}`, action: application ? "Abrir solicitação" : "Abrir loja" };
        }) };
      }
      case "tarifas": {
        let query = admin!.from("asaas_operations").select("id,remote_id,store_id,transfer_fee_cents,transfer_fee_recorded_at", { count: "exact" }).eq("environment", "production").eq("kind", "transfer").not("transfer_fee_cents", "is", null);
        if (reference) query = reference === rawReference && UUID.test(reference) ? query.eq("id", rawReference) : query.eq("remote_id", rawReference);
        const { data, count, error } = await query.gte("transfer_fee_recorded_at", from).lte("transfer_fee_recorded_at", to).order("transfer_fee_recorded_at", { ascending: false }).order("id").range(first, last);
        return { count, error, rows: ((data ?? []) as (Tables<"asaas_operations"> & { transfer_fee_recorded_at: string })[]).map((row) => ({ key: row.id, date: row.transfer_fee_recorded_at, label: "Tarifa de transferência registrada", reference: row.remote_id ?? row.id, value: Number(row.transfer_fee_cents), href: row.remote_id ? link("transferencias", row.remote_id) : `/operador/lojas/${row.store_id}`, action: row.remote_id ? "Buscar transferência" : "Abrir loja" })) };
      }
      case "revisoes": {
        let query = admin!.from("provider_webhook_events").select("id,charge_id,outcome,received_at,asaas_refunded_cents", { count: "exact" }).eq("provider", "asaas").in("outcome", Object.keys(REVIEW_LABELS)).like("charge_id", "asaas:production:%");
        if (reference) query = query.eq("charge_id", `asaas:production:${rawReference}`);
        const { data, count, error } = await query.gte("received_at", from).lte("received_at", to).order("received_at", { ascending: false }).order("id").range(first, last);
        return { count, error, rows: ((data ?? []) as Tables<"provider_webhook_events">[]).map((row) => ({ key: row.id, date: row.received_at, label: REVIEW_LABELS[row.outcome ?? ""] ?? "Evento recebido", reference: row.charge_id ?? row.id, value: row.asaas_refunded_cents ?? null, href: `/operador/conciliacao?historico=1&tipo=payment_problem&ref=${row.id}`, action: "Buscar conferência" })) };
      }
    }
  }

  const [result, purchase] = await Promise.all([read(), purchaseSearch]);
  const purchaseId: string | null = purchase.data?.id ?? null;
  if (result.error || typeof result.count !== "number") return { ...empty, purchaseId, protocolError: Boolean(purchase.error), status: "unavailable" as const };
  return { rows: result.rows, count: result.count, purchaseId, protocolError: Boolean(purchase.error), status: "ok" as const };
}
