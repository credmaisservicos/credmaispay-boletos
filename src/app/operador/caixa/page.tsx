import type { ReactNode } from "react";
import Link from "next/link";
import { AlarmClock, Banknote, FileText, Headset, Inbox, LifeBuoy, MessagesSquare, Scale, ShieldAlert, Undo2 } from "lucide-react";
import { FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { RECONCILIATION_KINDS, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, waitLabel } from "@/lib/ui/labels";

type Item = { key: string; group: string; kind: string; icon: ReactNode; title: string; detail: string; at: string; href: string };

const GROUPS: Record<string, string> = { analise: "Análise", lojas: "Lojas", clientes: "Clientes", dinheiro: "Dinheiro", meus: "Meus lembretes" };

const nowIso = () => new Date().toISOString();

/** The verb shown on each item, so the next step is clear before opening it. */
const ACTIONS: Record<string, string> = {
  "Análise": "Analisar", "Análise · cliente na loja": "Analisar agora", "Repasse com falha": "Reenviar repasse", "Dinheiro a conferir": "Conferir",
  "Pedido LGPD": "Responder", "Suporte da loja": "Responder", "Pedido do cliente": "Atender", "Mensagem na solicitação": "Responder",
  "Devolução": "Decidir", "Cancelamento": "Decidir", "Lembrete": "Abrir",
};
/** Waiting for more than two days: marked in the list. */
const isOld = (iso: string) => Date.now() - Date.parse(iso) > 2 * 24 * 60 * 60 * 1000;

/** Everything waiting for the operator in one place, oldest first. */
export default async function OperatorInboxPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, user } = await requireOperator();
  const requested = (await searchParams).tipo;
  const group = requested && GROUPS[requested] ? requested : "";
  const [{ data: tickets }, { data: requests }, { data: messages }, { data: cancellations }, { data: tasks }, { data: waiting }, { data: failedPayouts }, { data: lgpd }, { data: reconciliation }, { data: reconciliationSummary }] = await Promise.all([
    client.from("support_tickets").select("id, store_id, subject, last_message_at, created_at").neq("status", "closed").order("last_message_at", { ascending: true }).limit(100),
    client.from("customer_requests").select("id, customer_name, kind, message, created_at").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_inbox_messages"),
    client.from("sale_cancellation_requests").select("id, store_id, kind, reason, created_at").eq("status", "pending").order("created_at").limit(100),
    client.from("operator_tasks").select("id, title, due_at, application_id").eq("created_by", user.id).is("done_at", null).lte("due_at", nowIso()).order("due_at").limit(100),
    // Applications waiting for a first look, payouts the bank refused, open data-subject requests.
    client.from("applications").select("id, protocol, store_id, submitted_at, customer_waiting").eq("status", "submitted").order("submitted_at").limit(100),
    client.from("store_payouts").select("id, store_id, amount_cents, created_at").eq("status", "failed").order("created_at").limit(100),
    client.from("lgpd_requests").select("id, kind, created_at").eq("status", "open").order("created_at").limit(100),
    // Money exceptions that did not reconcile on their own (stuck payouts already appear as failed or in Repasses).
    client.rpc("operator_reconciliation", { p_kind: null, p_limit: 100 }),
    client.rpc("operator_reconciliation_summary"),
  ]);
  const moneyExceptions = ((reconciliation ?? []) as ReconciliationRow[]).filter((row) => row.kind !== "payout_stuck");
  const moneyToCheck = ((reconciliationSummary ?? []) as { kind: string; item_count: number }[]).filter((row) => row.kind !== "payout_stuck").reduce((sum, row) => sum + Number(row.item_count), 0);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...(tickets ?? []).map((row) => row.store_id), ...(cancellations ?? []).map((row) => row.store_id), ...(waiting ?? []).map((row) => row.store_id), ...(failedPayouts ?? []).map((row) => row.store_id)]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  const all: Item[] = [
    ...(waiting ?? []).map((row) => ({ key: `a-${row.id}`, group: "analise", kind: row.customer_waiting ? "Análise · cliente na loja" : "Análise", icon: <FileText size={16} />, title: `${storeName.get(row.store_id) ?? "Loja"} · ${row.protocol}`, detail: "Aguardando a primeira análise", at: row.submitted_at, href: `/operador/solicitacoes/${row.id}` })),
    ...(failedPayouts ?? []).map((row) => ({ key: `p-${row.id}`, group: "dinheiro", kind: "Repasse com falha", icon: <Banknote size={16} />, title: storeName.get(row.store_id) ?? "Loja", detail: `${money(Number(row.amount_cents))} não foi enviado. Confira a conta da loja e reenvie.`, at: row.created_at, href: "/operador/repasses" })),
    ...moneyExceptions.map((row) => ({ key: `x-${row.kind}-${row.ref}`, group: "dinheiro", kind: "Dinheiro a conferir", icon: <Scale size={16} />, title: `${RECONCILIATION_KINDS[row.kind]?.label ?? row.kind}${row.amount_cents ? ` · ${money(Number(row.amount_cents))}` : ""}`, detail: row.store_name ?? "Loja não identificada", at: row.happened_at ?? nowIso(), href: `/operador/conciliacao?tipo=${row.kind}` })),
    ...(lgpd ?? []).map((row) => ({ key: `l-${row.id}`, group: "clientes", kind: "Pedido LGPD", icon: <ShieldAlert size={16} />, title: `Pedido de ${row.kind}`, detail: "Responda dentro do prazo legal", at: row.created_at, href: "/operador/lgpd" })),
    ...(tickets ?? []).map((row) => ({ key: `t-${row.id}`, group: "lojas", kind: "Suporte da loja", icon: <LifeBuoy size={16} />, title: row.subject, detail: storeName.get(row.store_id) ?? "Loja", at: row.last_message_at ?? row.created_at, href: `/operador/suporte?chamado=${row.id}` })),
    ...(requests ?? []).map((row) => ({ key: `r-${row.id}`, group: "clientes", kind: "Pedido do cliente", icon: <Headset size={16} />, title: row.customer_name, detail: row.message.slice(0, 140), at: row.created_at, href: "/operador/atendimentos" })),
    ...((messages ?? []) as { application_id: string; protocol: string; store_name: string; body: string; created_at: string }[]).map((row) => ({ key: `m-${row.application_id}`, group: "lojas", kind: "Mensagem na solicitação", icon: <MessagesSquare size={16} />, title: `${row.store_name} · ${row.protocol}`, detail: row.body.slice(0, 140), at: row.created_at, href: `/operador/solicitacoes/${row.application_id}#conversa` })),
    ...(cancellations ?? []).map((row) => ({ key: `c-${row.id}`, group: "lojas", kind: row.kind === "devolucao" ? "Devolução" : "Cancelamento", icon: <Undo2 size={16} />, title: storeName.get(row.store_id) ?? "Loja", detail: row.reason, at: row.created_at, href: "/operador/cancelamentos" })),
    ...(tasks ?? []).map((row) => ({ key: `k-${row.id}`, group: "meus", kind: "Lembrete", icon: <AlarmClock size={16} />, title: row.title, detail: row.application_id ? "Ligado a uma solicitação" : "Lembrete pessoal", at: row.due_at, href: row.application_id ? `/operador/solicitacoes/${row.application_id}` : "/operador/tarefas" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const items = group ? all.filter((item) => item.group === group) : all;
  const counts = [
    { label: "Para analisar", value: (waiting ?? []).length, href: "/operador/fila" },
    { label: "Suporte", value: (tickets ?? []).length, href: "/operador/suporte" },
    { label: "Clientes", value: (requests ?? []).length, href: "/operador/atendimentos" },
    { label: "Mensagens", value: (messages ?? []).length, href: "/operador/fila" },
    { label: "Cancelamentos", value: (cancellations ?? []).length, href: "/operador/cancelamentos" },
    { label: "Lembretes", value: (tasks ?? []).length, href: "/operador/tarefas" },
    { label: "Repasses com falha", value: (failedPayouts ?? []).length, href: "/operador/repasses" },
    { label: "Dinheiro a conferir", value: moneyToCheck, href: "/operador/conciliacao" },
    { label: "LGPD", value: (lgpd ?? []).length, href: "/operador/lgpd" },
  ];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Caixa de entrada</h1><p>Tudo que espera resposta sua, do mais antigo para o mais novo.</p></div></div>
    {counts.some((count) => count.value > 0) && <nav className="inbox-counts" aria-label="Resumo">{counts.filter((count) => count.value > 0).map((count) => <Link key={count.label} href={count.href} className={count.value ? "has-items" : ""}><strong>{count.value}</strong><span>{count.label}</span></Link>)}</nav>}
    <FilterChips active={group || "todos"} items={[{ key: "todos", label: `Tudo · ${all.length}`, href: "/operador/caixa" }, ...Object.entries(GROUPS).map(([key, label]) => ({ key, label: `${label} · ${all.filter((item) => item.group === key).length}`, href: `/operador/caixa?tipo=${key}` }))]} />
    {items.length === 0 ? <div className="empty-state"><Inbox size={22} /><p>Nada esperando por você.</p><Link className="table-link" href="/operador/fila">Ir para a fila de análise</Link></div>
      : <ul className="inbox-list">{items.map((item) => <li key={item.key} className={isOld(item.at) ? "is-old" : undefined}><Link href={item.href}>
        <span className="inbox-icon">{item.icon}</span>
        <span className="inbox-main"><small title={formatDateTime(item.at)}>{item.kind} · {waitLabel(item.at)}</small><strong>{item.title}</strong><span>{item.detail}</span></span>
        <span className="inbox-action">{ACTIONS[item.kind] ?? "Abrir"} →</span>
      </Link></li>)}</ul>}
  </div>;
}
