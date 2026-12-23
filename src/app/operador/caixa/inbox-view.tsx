import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlarmClock,
  Banknote,
  FileSignature,
  FileText,
  Headset,
  IdCard,
  LifeBuoy,
  MessagesSquare,
  Scale,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import { heartbeatProblems, monthlyReportsScheduled, requiredHeartbeatJobs, type Heartbeat } from "@/lib/health";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperator } from "@/lib/operator/context";
import { Icon } from "@/components/op/icon";
import { type NotificationItem } from "@/lib/ui/notifications";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, formatDay, waitLabel } from "@/lib/ui/labels";

export type Item = {
  key: string;
  group: string;
  kind: string;
  icon: ReactNode;
  title: string;
  detail: string;
  at: string;
  href: string;
  action: string;
  storeId?: string;
  applicationId?: string;
  owner?: string;
  deadline?: string;
};

export type Params = {
  ver?: string;
  lista?: string;
  tipo?: string;
  q?: string;
  ordem?: string;
  pagina?: string;
  loja?: string;
  naloja?: string;
  adiados?: string;
  erro?: string;
  adiado?: string;
  voltou?: string;
  rotina?: string;
  lembrete?: string;
  pego?: string;
};

export const ROUTINE = [
  { item: "fila", href: "/operador/fila", label: "Fila de análise", hint: "solicitações aguardando decisão" },
  { item: "antecipacoes", href: "/operador/repasses", label: "Antecipações", hint: "a loja recebe em até 24 h" },
  { item: "conciliacao", href: "/operador/conciliacao", label: "Conciliação", hint: "banco × sistema" },
  { item: "cobranca", href: "/operador/cobranca-hoje", label: "Cobrança de hoje", hint: "vencidas e promessas" },
] as const;

export const FLASH: Record<string, string> = {
  adiado: "Item adiado. Ele volta para a caixa no horário escolhido.",
  voltou: "Item de volta na caixa.",
  lembrete: "Lembrete criado em Meus lembretes.",
  pego: "Item atribuído a você.",
  rotina: "Rotina atualizada.",
};

export const ERRORS: Record<string, string> = {
  adiar: "Não foi possível adiar o item.",
  rotina: "Não foi possível salvar a rotina.",
  lembrete: "Não foi possível criar o lembrete.",
  pegar: "Não foi possível atribuir: confira seu perfil ou se o item ainda está aberto.",
};

export const GROUPS: Record<string, string> = {
  analise: "Análise",
  lojas: "Lojas",
  clientes: "Clientes",
  dinheiro: "Financeiro",
  comercial: "Comercial",
  meus: "Meus lembretes",
};

export const PAGE_SIZE = 30;

export const AGES = [
  { key: "1h", label: "até 1 h", max: 3_600_000 },
  { key: "6h", label: "1–6 h", max: 21_600_000 },
  { key: "24h", label: "6–24 h", max: 86_400_000 },
  { key: "2d", label: "1–2 d", max: 172_800_000 },
  { key: "old", label: "+2 d", max: Infinity },
];

export const nowIso = () => new Date().toISOString();

export const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

export const EMPTY_COLUMN: Record<string, string> = {
  old: "Nada atrasado.",
  mid: "Nada no limite do prazo.",
  new: "O que chegar hoje aparece aqui.",
};

export const KIND_LOOK: Record<string, { icon: string; bg: string; fg: string; button: string; verb: string }> = {
  analise: { icon: "inbox", bg: "var(--orange-bg)", fg: "var(--orange)", button: "btn-orange", verb: "Analisar ficha" },
  antecipacao: { icon: "bolt", bg: "var(--green-bg)", fg: "var(--green)", button: "btn-green", verb: "Aprovar antecipação" },
  falha: { icon: "send", bg: "var(--red-bg)", fg: "var(--red)", button: "btn-red", verb: "Envio com falha" },
  identidade: { icon: "idcard", bg: "var(--orange-bg)", fg: "var(--orange)", button: "btn-primary", verb: "Conferir identidade" },
  aceite: { icon: "clock", bg: "var(--red-bg)", fg: "var(--red)", button: "btn-primary", verb: "Aceite parado" },
  conciliacao: { icon: "scale", bg: "var(--purple-bg)", fg: "var(--purple)", button: "btn-primary", verb: "Conciliar" },
  cliente: { icon: "chat", bg: "var(--blue-soft)", fg: "var(--blue)", button: "btn-primary", verb: "Responder no app" },
  mensagem: { icon: "chat", bg: "var(--blue-soft)", fg: "var(--blue)", button: "btn-primary", verb: "Mensagem da loja" },
  suporte: { icon: "store", bg: "var(--blue-soft)", fg: "var(--blue)", button: "btn-primary", verb: "Suporte da loja" },
  cancelamento: { icon: "xcircle", bg: "var(--red-bg)", fg: "var(--red)", button: "btn-primary", verb: "Pedido de cancelamento" },
  lgpd: { icon: "shield", bg: "var(--neutral-bg)", fg: "var(--navy)", button: "btn-primary", verb: "Pedido LGPD" },
  comercial: { icon: "phone", bg: "var(--neutral-bg)", fg: "var(--muted)", button: "btn-primary", verb: "Retorno comercial" },
};

export const NEED_KINDS = [
  { key: "analise", kinds: ["Cliente aguardando na loja", "Análise de crédito"], href: "/operador/fila" },
  { key: "antecipacao", kinds: ["Antecipação a aprovar"], href: "/operador/repasses" },
  { key: "falha", kinds: ["Antecipação com falha"], href: "/operador/repasses?filtro=falhas#historico" },
  { key: "identidade", kinds: ["Identidade a conferir"], href: "/operador/identidade" },
  { key: "aceite", kinds: ["Aceite parado"], href: "/operador/contratos" },
  { key: "conciliacao", kinds: ["Conciliação"], href: "/operador/conciliacao" },
  { key: "cliente", kinds: ["Pedido do cliente"], href: "/operador/atendimentos" },
  { key: "mensagem", kinds: ["Mensagem na solicitação"], href: "/operador/caixa?lista=1&tipo=lojas" },
  { key: "suporte", kinds: ["Suporte da loja"], href: "/operador/suporte" },
  { key: "cancelamento", kinds: ["Cancelamento", "Devolução"], href: "/operador/cancelamentos" },
  { key: "lgpd", kinds: ["Pedido LGPD"], href: "/operador/lgpd" },
  { key: "comercial", kinds: ["Retorno comercial hoje", "Retorno comercial vencido"], href: "/operador/prospeccao" },
] as const;

export async function loadInboxView({ searchParams }: { searchParams: Promise<Params> }) {
  const { client, user, membership } = await requireOperator();
  const params = await searchParams;
  const group = typeof params.tipo === "string" && Object.hasOwn(GROUPS, params.tipo) ? params.tipo : "";
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 160) : "";
  const newest = params.ordem === "recentes";
  const storeFilter = typeof params.loja === "string" && /^[0-9a-f-]{36}$/.test(params.loja) ? params.loja : "";
  const atStore = params.naloja === "1";
  const showSnoozed = params.adiados === "1";
  const listView = params.lista === "1";
  const canCommercial = operatorCan(membership.operator_role, "admin");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const canCredit = operatorCan(membership.operator_role, "credit");
  const canFinance = operatorCan(membership.operator_role, "finance");
  const results = await Promise.all([
    client
      .from("support_tickets")
      .select("id, store_id, subject, last_message_at, created_at, assignee_id")
      .eq("status", "open")
      .or(`paused_until.is.null,paused_until.lte.${nowIso()}`)
      .order("last_message_at", { ascending: true })
      .limit(100),
    client
      .from("customer_requests")
      .select("id, customer_name, kind, message, created_at, assignee_id")
      .eq("status", "open")
      .order("created_at")
      .limit(100),
    client.rpc("operator_inbox_messages").limit(100),
    client
      .from("sale_cancellation_requests")
      .select("id, store_id, kind, reason, created_at")
      .eq("status", "pending")
      .order("created_at")
      .limit(100),
    client
      .from("operator_tasks")
      .select("id, title, due_at, application_id")
      .or(`assignee_id.eq.${user.id},and(assignee_id.is.null,created_by.eq.${user.id})`)
      .is("done_at", null)
      .lte("due_at", nowIso())
      .order("due_at")
      .limit(100),
    client
      .from("applications")
      .select("id, protocol, store_id, submitted_at, customer_waiting")
      .eq("status", "submitted")
      .order("submitted_at")
      .limit(100),
    client.from("store_payouts").select("id, store_id, amount_cents, created_at").eq("status", "failed").order("created_at").limit(100),
    client.from("lgpd_requests").select("id, kind, created_at, due_on").eq("status", "open").order("created_at").limit(100),
    client.rpc("operator_reconciliation", { p_kind: null, p_limit: 100 }),
    canCommercial
      ? client
          .from("operator_prospects")
          .select("id, name, stage, next_contact_on", { count: "exact" })
          .not("stage", "in", "(closed,lost)")
          .lte("next_contact_on", today)
          .order("next_contact_on")
          .order("id")
          .limit(100)
      : Promise.resolve({ data: [], error: null, count: 0 }),
    client
      .from("store_payouts")
      .select("id, store_id, amount_cents, created_at")
      .eq("source", "advance")
      .eq("status", "awaiting_approval")
      .order("created_at")
      .limit(100),
    canCredit ? client.rpc("list_contract_identity_reviews") : Promise.resolve({ data: [], error: null }),
    client
      .from("sale_contracts")
      .select("sale_id, store_id, created_at")
      .eq("status", "pending")
      .lte("created_at", new Date(Date.parse(nowIso()) - 172_800_000).toISOString())
      .order("created_at")
      .limit(100),
  ]);
  const [
    { data: tickets },
    { data: requests },
    { data: messages },
    { data: cancellations },
    { data: tasks },
    { data: waiting },
    { data: failedPayouts },
    { data: lgpd },
    { data: reconciliation },
    { data: prospects },
    { data: advances },
    { data: identities },
    { data: staleContracts },
  ] = results;
  const sourceLabels = [
    "suporte das lojas",
    "pedidos dos clientes",
    "mensagens",
    "cancelamentos",
    "lembretes",
    "análises",
    "antecipações com falha",
    "LGPD",
    "conciliação",
    "retornos comerciais",
    "antecipações a aprovar",
    "identidades",
    "aceites parados",
  ];
  const failedSources = results.flatMap((result, index) => (result.error ? [sourceLabels[index]] : []));
  const limited = results.some((result) => Array.isArray(result.data) && result.data.length >= 100);
  // Page of each source, same order as sourceLabels (messages have no list of their own).
  const sourceHrefs = [
    "/operador/suporte",
    "/operador/atendimentos",
    "",
    "/operador/cancelamentos",
    "/operador/pendencias",
    "/operador/fila",
    "/operador/repasses",
    "/operador/lgpd",
    "/operador/conciliacao",
    "/operador/prospeccao",
    "/operador/repasses",
    "/operador/identidade",
    "/operador/contratos",
  ];
  const cutSources = results.flatMap((result, index) =>
    Array.isArray(result.data) && result.data.length >= 100 && sourceHrefs[index] ? [index] : [],
  );
  const todayStart = new Date(`${today}T00:00:00-03:00`).toISOString();
  const mine = `assignee_id.eq.${user.id},and(assignee_id.is.null,created_by.eq.${user.id})`;
  // Side cards: my tasks done today against the open ones, job health and stores blocking advances.
  const [
    { count: doneToday },
    { count: openTasks },
    { data: beats },
    { count: storesWithoutAccount },
    { data: snoozeRows },
    { data: routineRows },
    { data: queueSettings },
    { data: unreadRows, count: unreadCount },
  ] = await Promise.all([
    client.from("operator_tasks").select("id", { count: "exact", head: true }).or(mine).gte("done_at", todayStart),
    client.from("operator_tasks").select("id", { count: "exact", head: true }).or(mine).is("done_at", null),
    client.from("system_heartbeats").select("job, last_run_at, last_ok_at, last_error, details"),
    client.from("stores").select("id", { count: "exact", head: true }).eq("active", true).is("payout_method", null),
    client.from("operator_inbox_snoozes").select("item_key, until").eq("user_id", user.id).gt("until", nowIso()),
    client.from("operator_routine_checks").select("item").eq("user_id", user.id).eq("day", today),
    client.from("platform_settings").select("response_target_minutes").eq("singleton", true).maybeSingle(),
    client
      .from("user_notifications")
      .select("id, event_type, application_id, href, details, read_at, created_at", { count: "exact" })
      .eq("user_id", user.id)
      .is("read_at", null)
      .is("archived_at", null)
      .order("created_at", { ascending: false })
      .limit(3),
  ]);
  const snoozed = new Map(((snoozeRows ?? []) as { item_key: string; until: string }[]).map((row) => [row.item_key, row.until]));
  const routineDone = new Set(((routineRows ?? []) as { item: string }[]).map((row) => row.item));
  const { data: stores, error: storesError } = await selectByIds<{ id: string; name: string; payout_method: string | null }>(
    client,
    "stores",
    "id, name, payout_method",
    [
      ...(tickets ?? []).map((row) => row.store_id),
      ...(cancellations ?? []).map((row) => row.store_id),
      ...(waiting ?? []).map((row) => row.store_id),
      ...(failedPayouts ?? []).map((row) => row.store_id),
      ...(advances ?? []).map((row) => row.store_id),
      ...(staleContracts ?? []).map((row) => row.store_id),
    ],
  );
  if (storesError) failedSources.push("nomes das lojas");
  const ownerIds = [...(tickets ?? []), ...(requests ?? [])].flatMap((row) => (row.assignee_id ? [row.assignee_id] : []));
  const { data: owners } = await selectByIds<{ user_id: string; display_name: string | null }>(
    client,
    "user_memberships",
    "user_id, display_name",
    ownerIds,
    "user_id",
  );
  const ownerById = new Map(owners.map((row) => [row.user_id, row.display_name]));
  const ownerName = (id: string | null) => (id === user.id ? "Você" : id ? (ownerById.get(id) ?? "Operador da equipe") : "Sem responsável");
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const storeWithoutAccount = new Set(stores.filter((row) => !row.payout_method).map((row) => row.id));
  const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
  const all: Item[] = [
    ...(prospects ?? []).map((row) => ({
      key: `prospect-${row.id}`,
      group: "comercial",
      kind: row.next_contact_on === today ? "Retorno comercial hoje" : "Retorno comercial vencido",
      icon: <AlarmClock size={20} aria-hidden="true" />,
      title: row.name,
      detail: "Acompanhe o contato comercial na prospecção.",
      at: `${row.next_contact_on}T12:00:00-03:00`,
      href: `/operador/prospeccao?editar=${row.id}`,
      action: "Abrir contato",
      deadline: row.next_contact_on ? formatDay(row.next_contact_on) : undefined,
    })),
    ...(waiting ?? []).map((row) => ({
      key: `a-${row.id}`,
      group: "analise",
      kind: row.customer_waiting ? "Cliente aguardando na loja" : "Análise de crédito",
      icon: <FileText size={20} aria-hidden="true" />,
      title: `${storeName.get(row.store_id) ?? "Loja"} · ${row.protocol}`,
      detail: "Aguardando a primeira análise",
      at: row.submitted_at,
      storeId: row.store_id,
      applicationId: row.id,
      href: canCredit
        ? `/operador/analise?id=${row.id}&queue_return=${encodeURIComponent("/operador/caixa")}`
        : `/operador/solicitacoes/${row.id}`,
      action: canCredit ? "Analisar solicitação" : "Ver solicitação",
    })),
    ...(failedPayouts ?? []).map((row) => ({
      key: `p-${row.id}`,
      group: "dinheiro",
      kind: "Antecipação com falha",
      icon: <Banknote size={20} aria-hidden="true" />,
      storeId: row.store_id,
      title: storeName.get(row.store_id) ?? "Loja",
      detail: `${money(Number(row.amount_cents))} não foi enviado. Confira a conta de recebimento e a situação da antecipação.`,
      at: row.created_at,
      href: "/operador/repasses",
      action: canFinance ? "Conferir antecipações" : "Ver antecipações",
    })),
    ...(advances ?? []).map((row) => ({
      key: `ad-${row.id}`,
      group: "dinheiro",
      kind: "Antecipação a aprovar",
      icon: <Banknote size={20} aria-hidden="true" />,
      storeId: row.store_id,
      title: storeName.get(row.store_id) ?? "Loja",
      ...(storeWithoutAccount.has(row.store_id)
        ? {
            detail: `${money(Number(row.amount_cents))} travado: a loja não tem conta de recebimento.`,
            href: `/operador/lojas/${row.store_id}?aba=config#conta`,
            action: "Cadastrar conta",
          }
        : {
            detail: `${money(Number(row.amount_cents))} esperando aprovação. A loja recebe em até 24 horas.`,
            href: "/operador/repasses",
            action: canFinance ? "Aprovar antecipação" : "Ver antecipações",
          }),
      at: row.created_at,
    })),
    ...((reconciliation ?? []) as ReconciliationRow[])
      .filter((row) => row.kind !== "payout_stuck")
      .map((row) => ({
        key: `x-${row.kind}-${row.ref}`,
        group: "dinheiro",
        kind: "Conciliação",
        icon: <Scale size={20} aria-hidden="true" />,
        title: `${RECONCILIATION_KINDS[row.kind]?.label ?? row.kind}${row.amount_cents ? ` · ${money(Number(row.amount_cents))}` : ""}`,
        detail: row.store_name ?? "Loja não identificada",
        at: row.happened_at ?? nowIso(),
        href: `/operador/conciliacao?tipo=${row.kind}`,
        action: canFinance ? "Conferir valores" : "Ver conciliação",
      })),
    ...(lgpd ?? []).map((row) => ({
      key: `l-${row.id}`,
      group: "clientes",
      kind: "Pedido LGPD",
      icon: <ShieldAlert size={20} aria-hidden="true" />,
      title: `Pedido de ${row.kind}`,
      detail: "Consulte o pedido do titular e acompanhe o atendimento.",
      at: row.created_at,
      href: "/operador/lgpd",
      action: "Ver pedidos LGPD",
      deadline: row.due_on ? formatDay(row.due_on) : undefined,
    })),
    ...(tickets ?? []).map((row) => ({
      key: `t-${row.id}`,
      group: "lojas",
      kind: "Suporte da loja",
      icon: <LifeBuoy size={20} aria-hidden="true" />,
      storeId: row.store_id,
      title: row.subject,
      detail: storeName.get(row.store_id) ?? "Loja",
      at: row.last_message_at ?? row.created_at,
      href: `/operador/suporte/${row.id}`,
      action: "Abrir chamado",
      owner: ownerName(row.assignee_id),
    })),
    ...(requests ?? []).map((row) => ({
      key: `r-${row.id}`,
      group: "clientes",
      kind: "Pedido do cliente",
      icon: <Headset size={20} aria-hidden="true" />,
      title: row.customer_name || "Pedido do cliente",
      detail: row.message ?? "",
      at: row.created_at,
      href: `/operador/atendimentos?pedido=${row.id}`,
      action: "Ver atendimentos",
      owner: ownerName(row.assignee_id),
    })),
    ...((messages ?? []) as { application_id: string; protocol: string; store_name: string; body: string; created_at: string }[]).map(
      (row) => ({
        key: `m-${row.application_id}`,
        group: "lojas",
        kind: "Mensagem na solicitação",
        icon: <MessagesSquare size={20} aria-hidden="true" />,
        applicationId: row.application_id,
        title: `${row.store_name} · ${row.protocol}`,
        detail: row.body ?? "",
        at: row.created_at,
        href: `/operador/solicitacoes/${row.application_id}#conversa`,
        action: "Abrir conversa",
      }),
    ),
    ...(cancellations ?? []).map((row) => ({
      key: `c-${row.id}`,
      group: "lojas",
      kind: row.kind === "devolucao" ? "Devolução" : "Cancelamento",
      icon: <Undo2 size={20} aria-hidden="true" />,
      storeId: row.store_id,
      title: storeName.get(row.store_id) ?? "Loja",
      detail: row.reason,
      at: row.created_at,
      href: "/operador/cancelamentos",
      action: canFinance ? "Analisar pedidos" : "Ver pedidos",
    })),
    ...((identities ?? []) as { id: string; signer_name: string; store_name: string; document_type: string; consented_at: string }[]).map(
      (row) => ({
        key: `i-${row.id}`,
        group: "clientes",
        kind: "Identidade a conferir",
        icon: <IdCard size={20} aria-hidden="true" />,
        title: row.signer_name,
        detail: `${row.store_name} · ${row.document_type.toUpperCase()} e captura facial`,
        at: row.consented_at,
        href: "/operador/identidade",
        action: "Conferir identidade",
      }),
    ),
    ...(staleContracts ?? []).map((row) => ({
      key: `s-${row.sale_id}`,
      group: "clientes",
      kind: "Aceite parado",
      icon: <FileSignature size={20} aria-hidden="true" />,
      storeId: row.store_id,
      title: storeName.get(row.store_id) ?? "Loja",
      detail: "Contrato aguardando o aceite do cliente há mais de 2 dias.",
      at: row.created_at,
      href: "/operador/contratos",
      action: "Lembrar cliente",
    })),
    ...(tasks ?? []).map((row) => ({
      key: `k-${row.id}`,
      group: "meus",
      kind: "Lembrete",
      icon: <AlarmClock size={20} aria-hidden="true" />,
      title: row.title,
      applicationId: row.application_id ?? undefined,
      detail: row.application_id ? "Tarefa ligada a uma solicitação" : "Tarefa sob sua responsabilidade",
      at: row.due_at,
      href: `/operador/pendencias?filtro=overdue&q=${encodeURIComponent(row.title)}`,
      action: "Gerenciar tarefa",
      owner: "Você",
      deadline: formatDateTime(row.due_at),
    })),
  ];
  const loaded = all;
  const active = loaded.filter((item) => !snoozed.has(item.key));
  const pool = showSnoozed ? loaded.filter((item) => snoozed.has(item.key)) : active;
  const query = normalized(search);
  const filtered = pool
    .filter(
      (item) =>
        (!group || item.group === group) &&
        (!storeFilter || item.storeId === storeFilter) &&
        (!atStore || item.kind === "Cliente aguardando na loja") &&
        (!query || normalized(`${item.kind} ${item.title} ${item.detail}`).includes(query)),
    )
    .sort((a, b) => (newest ? Date.parse(b.at) - Date.parse(a.at) : Date.parse(a.at) - Date.parse(b.at)));
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(
    pages,
    typeof params.pagina === "string" && /^\d{1,5}$/.test(params.pagina) ? Math.max(1, Number(params.pagina)) : 1,
  );
  const items = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const href = (targetGroup: string, targetPage = 1) => {
    const next = new URLSearchParams();
    if (targetGroup) next.set("tipo", targetGroup);
    if (search) next.set("q", search);
    if (newest) next.set("ordem", "recentes");
    if (storeFilter) next.set("loja", storeFilter);
    if (atStore) next.set("naloja", "1");
    if (showSnoozed) next.set("adiados", "1");
    next.set("lista", "1");
    if (targetPage > 1) next.set("pagina", String(targetPage));
    return `/operador/caixa${next.size ? `?${next}` : ""}`;
  };
  const activeFilters = Boolean(group || search || newest || storeFilter || atStore || showSnoozed);
  const backHref = href(group, page);
  const now = Date.parse(nowIso());
  const waited = (item: Item) => now - Date.parse(item.at);
  const ages = AGES.map((age, index) => ({
    ...age,
    value: active.filter((item) => waited(item) < age.max && (index === 0 || waited(item) >= AGES[index - 1].max)).length,
  }));
  const moneyWaiting = [...(advances ?? []), ...(failedPayouts ?? [])].reduce((sum, row) => sum + Number(row.amount_cents), 0);
  const inStore = (waiting ?? []).filter((row) => row.customer_waiting).length;
  const old = active.filter((item) => waited(item) >= 172_800_000).length;
  const sections = [
    {
      key: "old",
      title: "Esperando há mais de 2 dias",
      hint: "Comece por aqui",
      items: items.filter((item) => waited(item) >= 172_800_000),
    },
    {
      key: "mid",
      title: "Entre 1 e 2 dias",
      hint: "Ainda dentro do prazo",
      items: items.filter((item) => waited(item) >= 86_400_000 && waited(item) < 172_800_000),
    },
    { key: "new", title: "Últimas 24 horas", hint: "Chegaram há pouco", items: items.filter((item) => waited(item) < 86_400_000) },
  ];
  const waitTone = (item: Item) => (waited(item) >= 172_800_000 ? "is-old" : waited(item) >= 86_400_000 ? "is-mid" : "is-new");
  const next = [...active].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
  const groupCounts = Object.entries(GROUPS).map(([key, label]) => ({
    key,
    label,
    count: active.filter((item) => item.group === key).length,
  }));
  const done = doneToday ?? 0;
  const doneTotal = done + (openTasks ?? 0);
  const requiredJobs = requiredHeartbeatJobs({
    monthlyReports: monthlyReportsScheduled(),
    ai: aiReviewConfigured(),
    asaasEnabled: process.env.ASAAS_ENABLED === "true",
    asaasConfigured: Boolean(getBankConfig()),
    bureau: bureauConfigured(),
    storeWebhooks: process.env.STORE_WEBHOOKS_ENABLED === "true",
    vision: Boolean(process.env.VISION_URL && process.env.VISION_TOKEN),
  });
  const jobProblems = heartbeatProblems((beats ?? []) as Heartbeat[], now, requiredJobs);
  const routineCounts: Record<string, number | null> = {
    fila: (waiting ?? []).length,
    antecipacoes: (advances ?? []).length + (failedPayouts ?? []).length,
    conciliacao: ((reconciliation ?? []) as ReconciliationRow[]).length,
    cobranca: null,
  };
  const routineLeft = ROUTINE.filter((row) => !routineDone.has(row.item)).length;
  const storeOptions = [
    ...new Map(loaded.filter((item) => item.storeId).map((item) => [item.storeId!, storeName.get(item.storeId!) ?? "Loja"])).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], "pt-BR"));
  const flash = Object.keys(FLASH).find((key) => params[key as keyof Params] === "1");
  const hour = Number(
    new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "numeric", hourCycle: "h23" }).format(new Date(now)),
  );
  const greeting = hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";
  // "Precisa de você": one row per kind of work, the most urgent item first, with the button that resolves it.
  const reminders = active.filter((item) => item.group === "meus");
  const needs = NEED_KINDS.flatMap((kind) => {
    const rows = active
      .filter((item) => (kind.kinds as readonly string[]).includes(item.kind) && item.group !== "meus")
      .sort(
        (a, b) =>
          Number(b.kind === "Cliente aguardando na loja") - Number(a.kind === "Cliente aguardando na loja") ||
          Date.parse(a.at) - Date.parse(b.at),
      );
    return rows.length ? [{ ...kind, first: rows[0], count: rows.length }] : [];
  });
  const needTotal = needs.reduce((sum, need) => sum + need.count, 0);
  // Deadline of each kind of work: the queue's response target for credit, 24 h for money and conversations, 2 days for the rest.
  const responseTarget = Number(queueSettings?.response_target_minutes ?? 30) * 60_000;
  const deadline = (item: Item) =>
    item.group === "analise"
      ? responseTarget
      : ["Antecipação a aprovar", "Antecipação com falha", "Pedido do cliente", "Suporte da loja", "Mensagem na solicitação"].includes(
            item.kind,
          )
        ? 86_400_000
        : item.kind === "Aceite parado"
          ? 0
          : 172_800_000;
  const sla = (item: Item) => (waited(item) > deadline(item) ? "is-bad" : waited(item) > deadline(item) * 0.75 ? "is-warn" : "is-ok");
  const unread = (unreadRows ?? []) as NotificationItem[];
  const slaClass = (item: Item) => (sla(item) === "is-bad" ? "sla-bad" : sla(item) === "is-warn" ? "sla-warn" : "sla-ok");
  const taskRow = (item: Item, kindKey: string) => {
    const look = KIND_LOOK[kindKey] ?? KIND_LOOK.lgpd;
    const button = kindKey === "analise" && item.kind !== "Cliente aguardando na loja" ? "btn-primary" : look.button;
    return (
      <div className="task-row" key={item.key}>
        <div className="task-icon" style={{ background: look.bg, color: look.fg }}>
          <Icon name={look.icon} size={19} />
        </div>
        <div className="task-body">
          <div className="task-title">
            {look.verb}: {item.title}
          </div>
          <div className="task-sub">{item.detail || item.kind}</div>
        </div>
        <span className={`sla ${slaClass(item)}`} title={formatDateTime(item.at)}>
          <Icon name="clock" size={12} />
          {item.kind === "Aceite parado" ? "parado" : "esperando"} {waitLabel(item.at)}
          {sla(item) === "is-bad" ? " · Prazo vencido" : ""}
        </span>
        <Link className={`btn ${button}`} href={item.href} prefetch={false}>
          {item.action}
        </Link>
      </div>
    );
  };
  const expandedKind = typeof params.ver === "string" ? params.ver : "";
  return {
    searchParams,
    client,
    user,
    membership,
    params,
    group,
    search,
    newest,
    storeFilter,
    atStore,
    showSnoozed,
    listView,
    canCommercial,
    today,
    canCredit,
    canFinance,
    results,
    tickets,
    requests,
    messages,
    cancellations,
    tasks,
    waiting,
    failedPayouts,
    lgpd,
    reconciliation,
    prospects,
    advances,
    identities,
    staleContracts,
    sourceLabels,
    failedSources,
    limited,
    sourceHrefs,
    cutSources,
    todayStart,
    mine,
    doneToday,
    openTasks,
    beats,
    storesWithoutAccount,
    snoozeRows,
    routineRows,
    queueSettings,
    unreadRows,
    unreadCount,
    snoozed,
    routineDone,
    stores,
    storesError,
    ownerIds,
    owners,
    ownerById,
    ownerName,
    storeName,
    storeWithoutAccount,
    money,
    all,
    loaded,
    active,
    pool,
    query,
    filtered,
    pages,
    page,
    items,
    href,
    activeFilters,
    backHref,
    now,
    waited,
    ages,
    moneyWaiting,
    inStore,
    old,
    sections,
    waitTone,
    next,
    groupCounts,
    done,
    doneTotal,
    requiredJobs,
    jobProblems,
    routineCounts,
    routineLeft,
    storeOptions,
    flash,
    hour,
    greeting,
    reminders,
    needs,
    needTotal,
    responseTarget,
    deadline,
    sla,
    unread,
    slaClass,
    taskRow,
    expandedKind,
  };
}

export type InboxView = Awaited<ReturnType<typeof loadInboxView>>;
