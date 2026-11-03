import type { ReactNode } from "react";
import Link from "next/link";
import { AlarmClock, Headset, Inbox, LifeBuoy, MessagesSquare, Undo2 } from "lucide-react";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime } from "@/lib/ui/labels";

type Item = { key: string; kind: string; icon: ReactNode; title: string; detail: string; at: string; href: string };

const nowIso = () => new Date().toISOString();

/** Everything waiting for the operator in one place, oldest first. */
export default async function OperatorInboxPage() {
  const { client, user } = await requireOperator();
  const [{ data: tickets }, { data: requests }, { data: messages }, { data: cancellations }, { data: tasks }] = await Promise.all([
    client.from("support_tickets").select("id, store_id, subject, last_message_at, created_at").neq("status", "closed").order("last_message_at", { ascending: true }).limit(100),
    client.from("customer_requests").select("id, customer_name, kind, message, created_at").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_inbox_messages"),
    client.from("sale_cancellation_requests").select("id, store_id, kind, reason, created_at").eq("status", "pending").order("created_at").limit(100),
    client.from("operator_tasks").select("id, title, due_at, application_id").eq("created_by", user.id).is("done_at", null).lte("due_at", nowIso()).order("due_at").limit(100),
  ]);
  const { data: stores } = await selectByIds<{ id: string; name: string }>(client, "stores", "id, name", [...(tickets ?? []).map((row) => row.store_id), ...(cancellations ?? []).map((row) => row.store_id)]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const items: Item[] = [
    ...(tickets ?? []).map((row) => ({ key: `t-${row.id}`, kind: "Suporte da loja", icon: <LifeBuoy size={16} />, title: row.subject, detail: storeName.get(row.store_id) ?? "Loja", at: row.last_message_at ?? row.created_at, href: `/operador/suporte?chamado=${row.id}` })),
    ...(requests ?? []).map((row) => ({ key: `r-${row.id}`, kind: "Pedido do cliente", icon: <Headset size={16} />, title: row.customer_name, detail: row.message.slice(0, 140), at: row.created_at, href: "/operador/atendimentos" })),
    ...((messages ?? []) as { application_id: string; protocol: string; store_name: string; body: string; created_at: string }[]).map((row) => ({ key: `m-${row.application_id}`, kind: "Mensagem na solicitação", icon: <MessagesSquare size={16} />, title: `${row.store_name} · ${row.protocol}`, detail: row.body.slice(0, 140), at: row.created_at, href: `/operador/solicitacoes/${row.application_id}#conversa` })),
    ...(cancellations ?? []).map((row) => ({ key: `c-${row.id}`, kind: row.kind === "devolucao" ? "Devolução" : "Cancelamento", icon: <Undo2 size={16} />, title: storeName.get(row.store_id) ?? "Loja", detail: row.reason, at: row.created_at, href: "/operador/cancelamentos" })),
    ...(tasks ?? []).map((row) => ({ key: `k-${row.id}`, kind: "Lembrete", icon: <AlarmClock size={16} />, title: row.title, detail: row.application_id ? "Ligado a uma solicitação" : "Lembrete pessoal", at: row.due_at, href: row.application_id ? `/operador/solicitacoes/${row.application_id}` : "/operador/tarefas" })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const counts = [
    { label: "Suporte", value: (tickets ?? []).length, href: "/operador/suporte" },
    { label: "Clientes", value: (requests ?? []).length, href: "/operador/atendimentos" },
    { label: "Mensagens", value: (messages ?? []).length, href: "/operador/fila" },
    { label: "Cancelamentos", value: (cancellations ?? []).length, href: "/operador/cancelamentos" },
    { label: "Lembretes", value: (tasks ?? []).length, href: "/operador/tarefas" },
  ];

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Caixa de entrada</h1><p>Tudo que espera resposta sua, do mais antigo para o mais novo.</p></div></div>
    <nav className="inbox-counts" aria-label="Resumo">{counts.map((count) => <Link key={count.label} href={count.href} className={count.value ? "has-items" : ""}><strong>{count.value}</strong><span>{count.label}</span></Link>)}</nav>
    {items.length === 0 ? <div className="empty-state"><Inbox size={22} /><p>Nada esperando por você.</p><Link className="table-link" href="/operador/fila">Ir para a fila de análise</Link></div>
      : <ul className="inbox-list">{items.map((item) => <li key={item.key}><Link href={item.href}>
        <span className="inbox-icon">{item.icon}</span>
        <span className="inbox-main"><small>{item.kind} · {formatDateTime(item.at)}</small><strong>{item.title}</strong><span>{item.detail}</span></span>
      </Link></li>)}</ul>}
  </div>;
}
