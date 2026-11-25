import "server-only";

import { requireOperatorPermission } from "@/lib/operator/context";
import { movementHref } from "@/lib/operator/movements";
import { ASAAS_POSTED_OUTCOMES } from "@/lib/operator/reconciliation";
import { operatorMonthRange } from "@/lib/operator-modules";
import { isPreviewMode } from "@/lib/preview/client";
import { selectAllPages, selectByIds } from "@/lib/queries/batch";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const CLOSING_CATEGORIES = {
  recebimentos: { label: "Recebimentos", basis: "Recibos pela data de registro do Asaas. Baixas Asaas sem recibo pelo mês em que o evento foi processado." },
  repasses: { label: "Repasses", basis: "Pela conclusão no sistema. Os itens de um lote são somados pela referência da transferência." },
  tarifas: { label: "Tarifas de transferência", basis: "Pelo primeiro registro da tarifa. Conferência com o último valor do Asaas gravado na operação." },
} as const;
export type ClosingCategory = keyof typeof CLOSING_CATEGORIES;
type Money = number | string | null;
type Receipt = { payment_id: string; gross_cents: Money; fee_cents: Money; received_at: string };
type Settlement = { charge_id: string; outcome: string; amount_cents: Money };
type MonthlySettlement = Settlement & { processed_at: string };
type Payout = { id: string; batch_id: string | null; provider_transfer_id: string | null; amount_cents: Money; completed_at: string };
type Batch = { id: string; provider_transfer_id: string | null };
type Operation = { remote_id: string; amount_cents: Money; result: unknown };
type TransferFee = { id: string; remote_id: string | null; transfer_fee_cents: Money; transfer_fee_recorded_at: string; result: unknown };
type Sources = { receipts: Receipt[]; settlements: Settlement[]; payouts: Payout[]; batches: Batch[]; operations: Operation[]; fees: TransferFee[]; unpairedSettlements: MonthlySettlement[] };

type CheckRow = {
  category: ClosingCategory;
  key: string;
  reference: string;
  date: string;
  bank: number | null;
  internal: number | null;
  difference: number | null;
  status: "match" | "difference" | "missing";
  detail: string;
  bankHref?: string;
  internalHref?: string;
};

const ASAAS_PREFIX = "asaas:production:";
const MAX_SOURCE_ROWS = 5_000;
const MAX_LOOKUP_IDS = 100;
const paymentReference = (reference: string) => ASAAS_PREFIX + reference;
const productionId = (reference: string | null) => reference?.startsWith(ASAAS_PREFIX) ? reference.slice(ASAAS_PREFIX.length) : null;

function cents(value: unknown) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+$/.test(value))) return null;
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
}

function operationValue(result: unknown, key: "remoteStatus" | "transferFeeCents") {
  return result && typeof result === "object" && !Array.isArray(result) ? (result as Record<string, unknown>)[key] : null;
}

function compare(row: Omit<CheckRow, "difference" | "status">): CheckRow {
  const difference = row.bank === null || row.internal === null ? null : row.bank - row.internal;
  return { ...row, difference, status: difference === null ? "missing" : difference === 0 ? "match" : "difference" };
}

function total(values: (number | null)[]) {
  if (!values.length || values.some((value) => value === null)) return null;
  const sum = values.reduce<number>((amount, value) => amount + (value ?? 0), 0);
  return Number.isSafeInteger(sum) ? sum : null;
}

export function closingComparisons(month: string, sources: Sources) {
  const href = (view: "recebimentos" | "baixas-asaas" | "transferencias" | "tarifas", reference: string, byReference = false) =>
    movementHref({ view, month, reference, page: 1, byReference });
  const events = new Map<string, Settlement[]>();
  for (const row of sources.settlements) {
    if (!ASAAS_POSTED_OUTCOMES.includes(row.outcome) || !productionId(row.charge_id)) continue;
    const prior = events.get(row.charge_id) ?? [];
    prior.push(row);
    events.set(row.charge_id, prior);
  }
  const receipts = sources.receipts.map((row) => {
    const reference = paymentReference(row.payment_id);
    const applied = events.get(reference) ?? [];
    return compare({
      category: "recebimentos", key: reference, reference: row.payment_id, date: row.received_at,
      bank: cents(row.gross_cents), internal: applied.length === 1 ? cents(applied[0].amount_cents) : null,
      detail: applied.length > 1 ? "Mais de uma baixa consta para esta referência. Confira os eventos."
        : applied.length === 0 ? "Sem baixa Asaas registrada para esta referência." : "Valor bruto do recibo e valor do evento de baixa.",
      bankHref: href("recebimentos", reference), internalHref: href("baixas-asaas", reference, true),
    });
  });

  const unpaired = new Map<string, MonthlySettlement[]>();
  for (const row of sources.unpairedSettlements) {
    const prior = unpaired.get(row.charge_id) ?? [];
    prior.push(row);
    unpaired.set(row.charge_id, prior);
  }
  const settlementsWithoutReceipt = [...unpaired].map(([reference, items]) => compare({
    category: "recebimentos", key: reference, reference: productionId(reference) ?? reference, date: items[0].processed_at,
    bank: null, internal: items.length === 1 ? cents(items[0].amount_cents) : null,
    detail: items.length === 1 ? "Baixa Asaas gravada sem recibo vinculado. Confira a confirmação e a disponibilidade no provedor."
      : "Há mais de uma baixa sem recibo comprovado para esta referência.",
    internalHref: href("baixas-asaas", reference),
  }));

  const batches = new Map(sources.batches.map((batch) => [batch.id, batch.provider_transfer_id]));
  const operations = new Map<string, Operation[]>();
  for (const op of sources.operations) {
    const prior = operations.get(op.remote_id) ?? [];
    prior.push(op);
    operations.set(op.remote_id, prior);
  }
  const groups = new Map<string, Payout[]>();
  for (const row of sources.payouts) {
    const reference = row.batch_id ? batches.get(row.batch_id) : row.provider_transfer_id;
    if (reference?.startsWith("asaas:sandbox:")) continue;
    const key = reference ?? row.batch_id ?? row.id;
    const prior = groups.get(key) ?? [];
    prior.push(row);
    groups.set(key, prior);
  }
  const payouts = [...groups].map(([reference, items]) => {
    const remote = productionId(reference);
    const evidence = remote ? operations.get(remote) ?? [] : [];
    const operation = evidence.length === 1 ? evidence[0] : null;
    const bank = operation && operationValue(operation.result, "remoteStatus") === "DONE" ? cents(operation.amount_cents) : null;
    return compare({
      category: "repasses", key: reference, reference: remote ?? reference, date: items[0].completed_at,
      bank, internal: total(items.map((item) => cents(item.amount_cents))),
      detail: bank === null ? "Sem confirmação DONE do Asaas gravada para esta referência."
        : items.length === 1 ? "Confirmação gravada do Asaas e conclusão registrada no sistema."
          : items.length + " repasses vinculados à mesma transferência.",
      internalHref: href("transferencias", reference, true),
    });
  });

  const fees = sources.fees.map((row) => {
    const bank = cents(operationValue(row.result, "transferFeeCents"));
    return compare({
      category: "tarifas", key: row.id, reference: row.remote_id ?? row.id, date: row.transfer_fee_recorded_at,
      bank, internal: cents(row.transfer_fee_cents),
      detail: bank === null ? "Sem valor Asaas gravado no retorno da operação." : "Tarifa no retorno gravado do Asaas e valor registrado no sistema.",
      internalHref: href("tarifas", row.remote_id ? paymentReference(row.remote_id) : row.id),
    });
  });

  return {
    rows: [...receipts, ...settlementsWithoutReceipt, ...payouts, ...fees],
    receiptFees: sources.receipts.length ? total(sources.receipts.map((row) => cents(row.fee_cents))) : 0,
  };
}

export async function readClosingComparisons(month: string) {
  const { client } = await requireOperatorPermission("finance");
  if (await isPreviewMode()) return { status: "preview" } as const;
  const admin = createSupabaseAdminClient();
  const period = operatorMonthRange(month);
  if (!admin || !period) return { status: "unavailable" } as const;
  const from = period.from + " 00:00:00 America/Sao_Paulo";
  const to = period.to + " 23:59:59.999999 America/Sao_Paulo";

  const [receipts, payouts, fees, monthSettlements] = await Promise.all([
    selectAllPages<Receipt>((first, last) => admin.from("asaas_receipts").select("payment_id,gross_cents,fee_cents,received_at")
      .eq("environment", "production").gte("received_at", from).lte("received_at", to)
      .order("received_at", { ascending: false }).order("payment_id").range(first, last), MAX_SOURCE_ROWS),
    selectAllPages<Payout>((first, last) => client.from("store_payouts").select("id,batch_id,provider_transfer_id,amount_cents,completed_at")
      .eq("status", "completed").gte("completed_at", from).lte("completed_at", to)
      .order("completed_at", { ascending: false }).order("id").range(first, last), MAX_SOURCE_ROWS),
    selectAllPages<TransferFee>((first, last) => admin.from("asaas_operations").select("id,remote_id,transfer_fee_cents,transfer_fee_recorded_at,result")
      .eq("environment", "production").eq("kind", "transfer").gte("transfer_fee_recorded_at", from).lte("transfer_fee_recorded_at", to)
      .order("transfer_fee_recorded_at", { ascending: false }).order("id").range(first, last), MAX_SOURCE_ROWS),
    selectAllPages<MonthlySettlement>((first, last) => admin.from("provider_webhook_events").select("charge_id,outcome,amount_cents,processed_at")
      .eq("provider", "asaas").like("charge_id", ASAAS_PREFIX + "%").in("outcome", ASAAS_POSTED_OUTCOMES)
      .gte("processed_at", from).lte("processed_at", to).order("processed_at", { ascending: false }).order("id").range(first, last), MAX_SOURCE_ROWS),
  ]);
  if ([receipts, payouts, fees, monthSettlements].some((result) => result.error)) return { status: "unavailable" } as const;
  if ([receipts, payouts, fees, monthSettlements].some((result) => result.truncated)) return { status: "limit" } as const;

  const references = receipts.data.map((row) => paymentReference(row.payment_id));
  const settlementQueries = Array.from({ length: Math.ceil(references.length / MAX_LOOKUP_IDS) }, (_, index) =>
    admin.from("provider_webhook_events").select("charge_id,outcome,amount_cents", { count: "exact" }).eq("provider", "asaas")
      .in("charge_id", references.slice(index * MAX_LOOKUP_IDS, (index + 1) * MAX_LOOKUP_IDS)).in("outcome", ASAAS_POSTED_OUTCOMES));
  // Limit concurrent lookups for months with many receipts.
  const settlements: Settlement[] = [];
  for (let index = 0; index < settlementQueries.length; index += 4) {
    const batch = await Promise.all(settlementQueries.slice(index, index + 4));
    for (const response of batch) {
      if (response.error || !response.data) return { status: "unavailable" } as const;
      if (response.count !== response.data.length) return { status: "limit" } as const;
      settlements.push(...response.data as Settlement[]);
    }
  }

  const knownReceiptIds = new Set(receipts.data.map((row) => row.payment_id));
  const unpairedCandidates = monthSettlements.data.filter((row) => !knownReceiptIds.has(productionId(row.charge_id) ?? ""));
  const otherReceipts = await selectByIds<Pick<Receipt, "payment_id">>(admin, "asaas_receipts", "payment_id",
    unpairedCandidates.flatMap((row) => productionId(row.charge_id) ?? []), "payment_id", { environment: "production" });
  if (otherReceipts.error) return { status: "unavailable" } as const;
  const otherReceiptReferences = new Set(otherReceipts.data.map((row) => paymentReference(row.payment_id)));
  const unpairedSettlements = unpairedCandidates.filter((row) => !otherReceiptReferences.has(row.charge_id));

  const batches = await selectByIds<Batch>(client, "store_payout_batches", "id,provider_transfer_id", payouts.data.flatMap((row) => row.batch_id ? [row.batch_id] : []));
  if (batches.error) return { status: "unavailable" } as const;
  const remoteIds = [...payouts.data.map((row) => row.provider_transfer_id), ...batches.data.map((row) => row.provider_transfer_id)]
    .flatMap((reference) => { const remote = productionId(reference); return remote ? [remote] : []; });
  const operations = await selectByIds<Operation>(admin, "asaas_operations", "remote_id,amount_cents,result", remoteIds, "remote_id", { environment: "production", kind: "transfer" });
  if (operations.error) return { status: "unavailable" } as const;
  return {
    status: "ok",
    ...closingComparisons(month, { receipts: receipts.data, settlements, payouts: payouts.data, batches: batches.data, operations: operations.data, fees: fees.data, unpairedSettlements }),
  } as const;
}

