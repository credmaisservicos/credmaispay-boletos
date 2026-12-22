import type { ReactNode } from "react";
import Link from "next/link";
import {
  AlarmClock,
  ArrowRight,
  Banknote,
  CheckCircle2,
  Clock3,
  FileSignature,
  FileText,
  Headset,
  IdCard,
  LifeBuoy,
  MessagesSquare,
  Play,
  Scale,
  Search,
  ShieldAlert,
  Undo2,
} from "lucide-react";
import {
  AdminAlert,
  AdminBadge,
  AdminEmpty,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPagination,
  AdminPanel,
  AdminScreen,
} from "@/components/operator/admin-ui";
import { AdminLiveRefresh } from "@/components/operator/admin-live-refresh";
import { remindInboxItem, snoozeInboxItem, takeInboxItem, toggleRoutine, wakeInboxItem } from "@/app/actions/inbox";
import { QUICK_TIMES } from "@/lib/operator/quick-times";
import { heartbeatProblems, monthlyReportsScheduled, requiredHeartbeatJobs, type Heartbeat } from "@/lib/health";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperator } from "@/lib/operator/context";
import { Icon } from "@/components/op/icon";
import { notificationHref, notificationText, type NotificationItem } from "@/lib/ui/notifications";
import { operatorCan } from "@/lib/operator/permissions";
import { RECONCILIATION_KINDS, type ReconciliationRow } from "@/lib/operator/reconciliation";
import { selectByIds } from "@/lib/queries/batch";
import { formatDateTime, formatDay, waitLabel } from "@/lib/ui/labels";
import { OperatorInboxDocumentSearch, OperatorInboxLive } from "./operator-inbox-live";
import "./operator-inbox.css";

type Item = {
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
type Params = {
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
const ROUTINE = [
  { item: "fila", href: "/operador/fila", label: "Fila de análise", hint: "solicitações aguardando decisão" },
  { item: "antecipacoes", href: "/operador/repasses", label: "Antecipações", hint: "a loja recebe em até 24 h" },
  { item: "conciliacao", href: "/operador/conciliacao", label: "Conciliação", hint: "banco × sistema" },
  { item: "cobranca", href: "/operador/cobranca-hoje", label: "Cobrança de hoje", hint: "vencidas e promessas" },
] as const;
const FLASH: Record<string, string> = {
  adiado: "Item adiado. Ele volta para a caixa no horário escolhido.",
  voltou: "Item de volta na caixa.",
  lembrete: "Lembrete criado em Meus lembretes.",
  pego: "Item atribuído a você.",
  rotina: "Rotina atualizada.",
};
const ERRORS: Record<string, string> = {
  adiar: "Não foi possível adiar o item.",
  rotina: "Não foi possível salvar a rotina.",
  lembrete: "Não foi possível criar o lembrete.",
  pegar: "Não foi possível atribuir: confira seu perfil ou se o item ainda está aberto.",
};
const GROUPS: Record<string, string> = {
  analise: "Análise",
  lojas: "Lojas",
  clientes: "Clientes",
  dinheiro: "Financeiro",
  comercial: "Comercial",
  meus: "Meus lembretes",
};
const PAGE_SIZE = 30;
const AGES = [
  { key: "1h", label: "até 1 h", max: 3_600_000 },
  { key: "6h", label: "1–6 h", max: 21_600_000 },
  { key: "24h", label: "6–24 h", max: 86_400_000 },
  { key: "2d", label: "1–2 d", max: 172_800_000 },
  { key: "old", label: "+2 d", max: Infinity },
];
const nowIso = () => new Date().toISOString();
const normalized = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

/** Pending work under the operator's own session and RLS. No action executes from this list. */
export default async function OperatorInboxPage({ searchParams }: { searchParams: Promise<Params> }) {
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
  if (!listView) {
    const kindRows = NEED_KINDS.flatMap((kind) => {
      const rows = active
        .filter((item) => (kind.kinds as readonly string[]).includes(item.kind) && item.group !== "meus")
        .sort(
          (a, b) =>
            Number(b.kind === "Cliente aguardando na loja") - Number(a.kind === "Cliente aguardando na loja") ||
            Date.parse(a.at) - Date.parse(b.at),
        );
      return rows.length ? [{ key: kind.key, rows }] : [];
    });
    const onReminders = group === "meus";
    return (
      <>
        <AdminLiveRefresh seconds={60} />
        <OperatorInboxLive />
        <div className="screen-head">
          <div className="titles">
            <h1>Precisa de você</h1>
            <div className="lede">{greeting}. Isto é o que espera ação sua hoje.</div>
          </div>
        </div>
        {flash && <AdminAlert tone="success">{FLASH[flash]}</AdminAlert>}
        {params.erro && ERRORS[params.erro] && <AdminAlert tone="danger">{ERRORS[params.erro]}</AdminAlert>}
        {failedSources.length > 0 && (
          <AdminAlert tone="warning">
            Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores podem estar incompletos.
          </AdminAlert>
        )}
        <div style={{ marginBottom: 12 }}>
          <div className="tabs" role="tablist">
            <Link className={`tab${onReminders ? "" : " active"}`} href="/operador/caixa" role="tab" aria-selected={!onReminders}>
              Precisa de você<span className="t-count">{needTotal}</span>
            </Link>
            <Link className={`tab${onReminders ? " active" : ""}`} href="/operador/caixa?tipo=meus" role="tab" aria-selected={onReminders}>
              Meus lembretes<span className="t-count">{reminders.length}</span>
            </Link>
            <Link className="tab" href="/operador/caixa?lista=1" role="tab" aria-selected={false}>
              Lista completa<span className="t-count">{active.length}</span>
            </Link>
          </div>
        </div>
        <div className="grid-main-side">
          <div className="card">
            <div className="task-list">
              {onReminders ? (
                reminders.length ? (
                  reminders.map((item) => (
                    <div className="task-row" key={item.key}>
                      <div className="task-icon" style={{ background: "var(--neutral-bg)", color: "var(--muted)" }}>
                        <Icon name="clock" size={19} />
                      </div>
                      <div className="task-body">
                        <div className="task-title">{item.title}</div>
                        <div className="task-sub">{item.deadline ?? waitLabel(item.at)}</div>
                      </div>
                      <Link className="btn btn-primary" href={item.href} prefetch={false}>
                        {item.action}
                      </Link>
                    </div>
                  ))
                ) : (
                  <div className="empty">
                    <h3>Nenhum lembrete vencido</h3>
                    <p>Os lembretes criados por você aparecem aqui quando chega o horário.</p>
                  </div>
                )
              ) : kindRows.length ? (
                kindRows.map((kind) => {
                  const open = expandedKind === kind.key;
                  return (
                    <div key={kind.key}>
                      {(open ? kind.rows : kind.rows.slice(0, 1)).map((item) => taskRow(item, kind.key))}
                      {kind.rows.length > 1 && (
                        <div className="task-more-row">
                          <Link
                            className="btn btn-sm btn-ghost"
                            href={open ? "/operador/caixa" : `/operador/caixa?ver=${kind.key}`}
                            scroll={false}
                          >
                            {open ? "Mostrar só o primeiro" : `Ver todos os ${kind.rows.length} desta categoria`}
                          </Link>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="empty">
                  <h3>Nada esperando por você</h3>
                  <p>Quando uma ficha, antecipação, cobrança ou conversa precisar de ação, ela aparece aqui com o botão que resolve.</p>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="card card-pad">
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h2 className="section-title" style={{ flex: 1 }}>
                  Avisos
                </h2>
                {unreadCount ? (
                  <span className="badge b-red">{unreadCount} não lido(s)</span>
                ) : (
                  <span className="badge b-green">Tudo lido</span>
                )}
              </div>
              {unread.length ? (
                <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, fontSize: 13 }}>
                  {unread.map((item) => (
                    <Link
                      key={item.id}
                      href={notificationHref(item, "operator")}
                      prefetch={false}
                      style={{ color: "inherit", textDecoration: "none" }}
                    >
                      <b>{notificationText(item, "operator")}</b>
                      <div className="small muted">{waitLabel(item.created_at)}</div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="small muted" style={{ margin: "8px 0 0" }}>
                  Nada novo esperando você.
                </p>
              )}
              <Link className="btn btn-sm" style={{ marginTop: 12 }} href="/operador/notificacoes">
                <Icon name="bell" size={14} />
                Abrir central de avisos
              </Link>
            </div>
            <div className="card card-pad">
              <h2 className="section-title">Hoje na operação</h2>
              <div className="section-sub">Atualizado a cada minuto</div>
              <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 9, fontSize: 13.5 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Itens abertos</span>
                  <b>{active.length}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Esperando há mais de 2 dias</span>
                  <b>{old}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Clientes aguardando na loja</span>
                  <b>{inStore}</b>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span className="muted">Dinheiro aguardando</span>
                  <b>{money(moneyWaiting)}</b>
                </div>
                <Link
                  href="/operador/saude"
                  style={{ display: "flex", justifyContent: "space-between", color: "inherit", textDecoration: "none" }}
                >
                  <span className="muted">Rotinas automáticas</span>
                  <b style={jobProblems.length ? { color: "var(--red)" } : undefined}>
                    {jobProblems.length ? `${jobProblems.length} com problema` : "Em dia"}
                  </b>
                </Link>
              </div>
            </div>
            <div className="card card-pad">
              <h2 className="section-title">Atalhos</h2>
              <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 8, fontSize: 13, color: "var(--muted)" }}>
                <div>
                  <span className="kbd">Ctrl K</span>&nbsp; buscar qualquer tela, cliente ou ação
                </div>
                <div>
                  <span className="kbd">J</span> <span className="kbd">K</span>&nbsp; navegar nas filas
                </div>
                <div>
                  <span className="kbd">A</span> <span className="kbd">I</span> <span className="kbd">R</span>&nbsp; selecionar decisão na
                  análise
                </div>
                <div>
                  <span className="kbd">Esc</span>&nbsp; fechar painel
                </div>
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }
  return (
    <AdminScreen>
      <AdminLiveRefresh seconds={60} />
      <OperatorInboxLive />
      <AdminHeading
        title="Precisa de você"
        description={`${greeting}. Isto é o que espera ação sua hoje: cada item se resolve no botão.`}
        actions={
          <>
            <OperatorInboxDocumentSearch className="a2-inbox-document-search" role="search" aria-label="Consultar CPF ou CNPJ">
              <Search size={15} aria-hidden="true" />
              <label htmlFor="quick-document" className="screen-reader-only">
                CPF ou CNPJ
              </label>
              <input
                id="quick-document"
                name="documento"
                required
                inputMode="text"
                autoComplete="off"
                placeholder="Consultar CPF ou CNPJ"
                maxLength={18}
              />
              <button className="a2-button" type="submit">
                Consultar
              </button>
            </OperatorInboxDocumentSearch>
            <Link className="a2-button is-primary" href={next?.href ?? "/operador/fila"} prefetch={false}>
              <Play size={14} aria-hidden="true" />
              {next ? "Começar pelo mais antigo" : "Abrir fila de análise"}
            </Link>
          </>
        }
      />
      {flash && <AdminAlert tone="success">{FLASH[flash]}</AdminAlert>}
      {params.erro && ERRORS[params.erro] && <AdminAlert tone="danger">{ERRORS[params.erro]}</AdminAlert>}
      {failedSources.length > 0 && (
        <AdminAlert tone="warning">
          Não foi possível carregar: {failedSources.join(", ")}. Os itens e contadores podem estar incompletos.
        </AdminAlert>
      )}
      {limited && (
        <AdminAlert tone="warning">
          Esta caixa carrega até 100 registros por fonte. A busca e os contadores usam esse recorte.
          {cutSources.map((index) => (
            <Link key={index} className="a2-text-link" href={sourceHrefs[index]}>
              {" "}
              Abrir {sourceLabels[index]}
            </Link>
          ))}
        </AdminAlert>
      )}

      <nav className="op-need-tabs" aria-label="Visões da caixa">
        <Link href="/operador/caixa" aria-current={!listView && group !== "meus" ? "page" : undefined}>
          Precisa de você<span>{needTotal}</span>
        </Link>
        <Link href="/operador/caixa?tipo=meus" aria-current={!listView && group === "meus" ? "page" : undefined}>
          Meus lembretes<span>{reminders.length}</span>
        </Link>
        <Link href="/operador/caixa?lista=1" aria-current={listView ? "page" : undefined}>
          Lista completa<span>{active.length}</span>
        </Link>
      </nav>

      <AdminMetrics>
        <AdminMetric
          label="Itens abertos"
          value={active.length}
          hint={`${groupCounts.filter((row) => row.count).length} áreas com pendências`}
        />
        <AdminMetric label="Esperando há mais de 2 dias" value={old} hint={old ? "Priorize os mais antigos" : "Nenhum item atrasado"} />
        <AdminMetric label="Clientes aguardando na loja" value={inStore} />
        <AdminMetric label="Concluídos hoje" value={`${done} de ${doneTotal}`} />
      </AdminMetrics>

      <AdminPanel
        title="Próximo item"
        description={
          next
            ? `${next.kind} · ${GROUPS[next.group]} · aguardando ${waitLabel(next.at)}${next.owner ? ` · responsável: ${next.owner}` : ""}${next.deadline ? ` · prazo: ${next.deadline}` : ""}`
            : "Nada aguardando agora."
        }
        actions={
          next && (
            <AdminBadge tone={waited(next) >= 172_800_000 ? "danger" : waited(next) >= 86_400_000 ? "warning" : "neutral"}>
              {waitLabel(next.at)}
            </AdminBadge>
          )
        }
        className="a2-inbox-next"
      >
        {next ? (
          <div className="a2-inbox-next-content">
            <div>
              <h2>{next.title}</h2>
              {next.detail && <p>{next.detail}</p>}
            </div>
            <div className="a2-inbox-next-actions">
              <Link className="a2-button is-primary" href={next.href} prefetch={false}>
                {next.action}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
              <form action={snoozeInboxItem}>
                <input type="hidden" name="item_key" value={next.key} />
                <input type="hidden" name="until" value="1h" />
                <input type="hidden" name="back" value={backHref} />
                <button type="submit" className="a2-button is-secondary">
                  Pular por 1 hora
                </button>
              </form>
            </div>
          </div>
        ) : (
          <AdminEmpty
            title="Caixa zerada"
            description="Quando chegar uma análise, antecipação, pedido de cliente ou chamado, o item mais antigo aparecerá aqui."
            action={
              <Link className="a2-button is-primary" href="/operador/fila">
                Abrir fila de análise
              </Link>
            }
          />
        )}
      </AdminPanel>

      <AdminPanel
        title="Lista de trabalho"
        description={`${group ? `${GROUPS[group]} · ` : ""}${filtered.length} ${filtered.length === 1 ? "item" : "itens"}`}
      >
        <nav className="a2-inbox-tabs" aria-label="Filtrar por área">
          {[{ key: "", label: "Todas", count: active.length }, ...groupCounts].map((tab) => (
            <Link key={tab.key || "all"} href={href(tab.key)} aria-current={tab.key === group ? "page" : undefined}>
              {tab.label}
              <span>{tab.count}</span>
            </Link>
          ))}
        </nav>
        <form action="/operador/caixa" method="get" role="search" aria-label="Filtrar lista de trabalho" className="a2-inbox-filters">
          <input type="hidden" name="lista" value="1" />
          <input type="hidden" name="tipo" value={group} />
          <label className="a2-field">
            <span>Buscar</span>
            <input
              id="a2-inbox-search"
              type="search"
              name="q"
              defaultValue={search}
              maxLength={160}
              placeholder="Cliente, loja, protocolo ou assunto"
              autoComplete="off"
            />
          </label>
          <label className="a2-field">
            <span>Ordenar</span>
            <select name="ordem" defaultValue={newest ? "recentes" : ""}>
              <option value="">Mais antigos</option>
              <option value="recentes">Mais recentes</option>
            </select>
          </label>
          <label className="a2-field">
            <span>Loja</span>
            <select name="loja" defaultValue={storeFilter}>
              <option value="">Todas as lojas</option>
              {storeOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="a2-inbox-check">
            <input type="checkbox" name="naloja" value="1" defaultChecked={atStore} /> Cliente aguardando na loja
          </label>
          <label className="a2-inbox-check">
            <input type="checkbox" name="adiados" value="1" defaultChecked={showSnoozed} /> Mostrar itens adiados ({snoozed.size})
          </label>
          <button type="submit" className="a2-button is-primary">
            Aplicar filtros
          </button>
          {activeFilters && (
            <Link className="a2-text-link" href="/operador/caixa">
              Limpar filtros
            </Link>
          )}
        </form>
        <div className="a2-inbox-columns">
          {sections
            .filter((section) => section.items.length > 0 || sections.every((other) => other.items.length === 0))
            .map((section) => (
              <section key={section.key} aria-labelledby={`inbox-${section.key}`}>
                <header>
                  <h3 id={`inbox-${section.key}`}>{section.title}</h3>
                  <AdminBadge>{section.items.length}</AdminBadge>
                </header>
                {section.items.length === 0 ? (
                  <p className="a2-helptext">{activeFilters ? "Nada com esses filtros." : EMPTY_COLUMN[section.key]}</p>
                ) : (
                  <ul>
                    {section.items.map((item) => (
                      <li key={item.key}>
                        <Link
                          href={item.href}
                          prefetch={false}
                          aria-label={`${item.action}: ${item.title}`}
                          className={`a2-inbox-row ${waitTone(item)}`}
                        >
                          <span className="a2-inbox-icon">{item.icon}</span>
                          <span className="a2-inbox-copy">
                            <small>
                              {item.kind} · {GROUPS[item.group]}
                            </small>
                            <strong>{item.title}</strong>
                            {item.owner && <small>Responsável: {item.owner}</small>}
                            {item.deadline && <small>Prazo: {item.deadline}</small>}
                            {item.detail && <small>{item.detail}</small>}
                            <small className="a2-inbox-meta">
                              <Clock3 size={12} aria-hidden="true" />
                              <time dateTime={item.at} title={formatDateTime(item.at)}>
                                {waitLabel(item.at)}
                              </time>
                            </small>
                            <span className="a2-inbox-go">
                              {item.action} <ArrowRight size={13} aria-hidden="true" />
                            </span>
                          </span>
                        </Link>
                        <div className="a2-inbox-item-actions">
                          {/^(a|r|t)-/.test(item.key) && !showSnoozed && (
                            <form action={takeInboxItem}>
                              <input type="hidden" name="item_key" value={item.key} />
                              <input type="hidden" name="back" value={backHref} />
                              <button type="submit" className="a2-button">
                                Pegar para mim
                              </button>
                            </form>
                          )}
                          {showSnoozed ? (
                            <form action={wakeInboxItem}>
                              <input type="hidden" name="item_key" value={item.key} />
                              <input type="hidden" name="back" value={backHref} />
                              <button type="submit" className="a2-button">
                                Trazer de volta{snoozed.get(item.key) ? ` · ${formatDateTime(snoozed.get(item.key)!)}` : ""}
                              </button>
                            </form>
                          ) : (
                            <details className="a2-inbox-later">
                              <summary className="a2-button is-secondary">Adiar</summary>
                              <div>
                                <p className="a2-inbox-later-label">Tirar da lista até</p>
                                {(["1h", "tarde", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={snoozeInboxItem}>
                                    <input type="hidden" name="item_key" value={item.key} />
                                    <input type="hidden" name="until" value={option} />
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                                <p className="a2-inbox-later-label">Criar lembrete para</p>
                                {(["1h", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={remindInboxItem}>
                                    <input type="hidden" name="title" value={item.title} />
                                    <input type="hidden" name="until" value={option} />
                                    {item.applicationId && <input type="hidden" name="application_id" value={item.applicationId} />}
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                              </div>
                            </details>
                          )}
                          {showSnoozed && (
                            <details>
                              <summary className="a2-button">Lembrar depois</summary>
                              <div>
                                {(["1h", "amanha", "segunda"] as const).map((option) => (
                                  <form key={option} action={remindInboxItem}>
                                    <input type="hidden" name="title" value={item.title} />
                                    <input type="hidden" name="until" value={option} />
                                    {item.applicationId && <input type="hidden" name="application_id" value={item.applicationId} />}
                                    <input type="hidden" name="back" value={backHref} />
                                    <button type="submit">{QUICK_TIMES[option]}</button>
                                  </form>
                                ))}
                              </div>
                            </details>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
        </div>
        <AdminPagination
          page={page}
          count={filtered.length}
          pageSize={PAGE_SIZE}
          href={(n) => href(group, n)}
          label="Páginas da caixa de entrada"
        />
      </AdminPanel>

      <div className="a2-inbox-secondary">
        <AdminPanel title="Rotina do dia" description={`${routineLeft ? `${routineLeft} de ${ROUTINE.length} por fazer` : "Concluída"}`}>
          <ul className="a2-inbox-routine">
            {ROUTINE.map((row) => {
              const doneItem = routineDone.has(row.item);
              return (
                <li key={row.item}>
                  <form action={toggleRoutine}>
                    <input type="hidden" name="item" value={row.item} />
                    <input type="hidden" name="back" value={backHref} />
                    <button
                      type="submit"
                      className="a2-inbox-routine-toggle"
                      aria-pressed={doneItem}
                      aria-label={`${doneItem ? "Desmarcar" : "Marcar como feito"}: ${row.label}`}
                    >
                      {doneItem && <CheckCircle2 size={15} aria-hidden="true" />}
                    </button>
                  </form>
                  <Link href={row.href} prefetch={false}>
                    <strong>
                      {row.label}
                      {routineCounts[row.item] ? ` · ${routineCounts[row.item]}` : ""}
                    </strong>
                    <small>{row.hint}</small>
                  </Link>
                </li>
              );
            })}
          </ul>
        </AdminPanel>
        <AdminPanel
          title="Sistema e recebimentos"
          actions={
            <Link className="a2-text-link" href="/operador/saude">
              Abrir saúde
            </Link>
          }
        >
          <ul className="a2-inbox-system">
            <li>
              <Link href="/operador/saude">
                <span>{jobProblems.length ? "Atenção" : "Em dia"}</span>
                <strong>{jobProblems.length ? `${jobProblems.length} rotina(s) com problema` : "Rotinas automáticas"}</strong>
                <small>
                  {jobProblems.length
                    ? jobProblems
                        .slice(0, 2)
                        .map((row) => `${row.label}: ${row.problem}`)
                        .join(" · ")
                    : "Lembretes, backup e verificações"}
                </small>
              </Link>
            </li>
            <li>
              <Link href="/operador/lojas?filtro=incompleto">
                <span>{storesWithoutAccount ? "Atenção" : "Em dia"}</span>
                <strong>{storesWithoutAccount ? `${storesWithoutAccount} loja(s) sem conta de recebimento` : "Contas das lojas"}</strong>
                <small>{storesWithoutAccount ? "Antecipações travadas até o cadastro" : "Antecipações podem ser enviadas"}</small>
              </Link>
            </li>
            <li>
              <Link href="/operador/repasses">
                <span>Em análise</span>
                <strong>{money(moneyWaiting)} · dinheiro aguardando</strong>
                <small>
                  {(advances ?? []).length} antecipação(ões) a aprovar · {(failedPayouts ?? []).length} com falha
                </small>
              </Link>
            </li>
          </ul>
        </AdminPanel>
        <details className="a2-panel a2-inbox-details">
          <summary>Idade dos itens e atalhos de teclado</summary>
          <ul>
            {ages.map((age) => (
              <li key={age.key}>
                <span>{age.label}</span>
                <strong>{age.value}</strong>
              </li>
            ))}
          </ul>
          <p className="a2-helptext">
            Atalhos: <kbd>J</kbd>/<kbd>K</kbd> percorrem a lista, <kbd>Enter</kbd> abre o item e <kbd>/</kbd> foca a busca.
          </p>
        </details>
      </div>
      <nav className="a2-inbox-shortcuts" aria-label="Atalhos de operação">
        <Link href="/operador/pendencias#nova-tarefa">Nova tarefa</Link>
        <Link href="/operador/tarefas">Meus lembretes</Link>
        <Link href="/operador/fila">Fila de análise</Link>
        <Link href="/operador/cobranca-hoje">Cobrança de hoje</Link>
        <Link href="/operador/atendimentos">Atendimento ao cliente</Link>
        <Link href="/operador/suporte">Suporte às lojas</Link>
      </nav>
    </AdminScreen>
  );
}

const EMPTY_COLUMN: Record<string, string> = {
  old: "Nada atrasado.",
  mid: "Nada no limite do prazo.",
  new: "O que chegar hoje aparece aqui.",
};

// Look of each kind of work on the home (prototype colors: orange waits, green money, red failures, purple reconciliation).
const KIND_LOOK: Record<string, { icon: string; bg: string; fg: string; button: string; verb: string }> = {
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

const NEED_KINDS = [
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
