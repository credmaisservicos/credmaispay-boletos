import Link from "next/link";
import { z } from "zod";
import { AdminAlert, AdminBar, AdminHeading, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { ErrorNote } from "@/components/ui";
import { Icon } from "@/components/op/icon";
import { selectAllPages } from "@/lib/queries/batch";
import { registrationMissing, type StoreRegistrationRow } from "@/lib/store/registration";
import { storeAlerts, storeHealthLevel } from "@/lib/store/health";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { normalizeStoreDocumentSearch, operatorStoreHref, operatorStoreRegistrationHref } from "@/lib/operator/store-directory.mjs";
import { addDays } from "@/lib/ui/dates";
import { formatCents, todayInBrazil } from "@/lib/ui/labels";
import { queryText } from "@/lib/ui/search-params.mjs";
import { OperatorListSavedFilters } from "@/components/operator/list-saved-filters";
import { loadOperatorListFilters } from "@/lib/operator/saved-list-filters";

type DirectoryStore = Partial<StoreRegistrationRow> & {
  id: string;
  name: string;
  created_at: string;
  active: boolean;
  payout_method: string | null;
  parent_store_id: string | null;
  city: string | null;
  state: string | null;
  address_line: string | null;
  address_number: string | null;
};

const directoryMetrics = z.array(
  z.object({
    store_id: z.guid(),
    sold_cents: z.number().int().nonnegative(),
    overdue_cents: z.number().int().nonnegative(),
    open_count: z.number().int().nonnegative(),
    blocked: z.boolean(),
  }),
);
const locationOf = (store: Pick<DirectoryStore, "city" | "state">) => [store.city, store.state].filter(Boolean).join(" · ");
const sinceLabel = (date: string) => new Intl.DateTimeFormat("pt-BR", { month: "short", year: "numeric" }).format(new Date(date));
const money = (value: number | null, unavailable: boolean) => (unavailable || value == null ? "—" : formatCents(value));

function healthBadge(level: "ok" | "attention" | "critical") {
  if (level === "critical") return <span className="b-red badge">Risco</span>;
  if (level === "attention") return <span className="b-orange badge">Atenção</span>;
  return <span className="b-green badge">Saúde boa</span>;
}
function kv(rows: Array<[string, React.ReactNode]>) {
  return (
    <div className="kv">
      {rows.map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  );
}

export default async function OperatorStoresPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    aba?: string;
    abrir?: string;
    erro?: string;
    voltar?: string;
    filtro?: string;
    ordem?: string;
    filtro_salvo?: string;
  }>;
}) {
  const { client, membership, user } = await requireOperator();
  const params = await searchParams;
  const canReviewSignups = operatorCan(membership.operator_role, "admin");
  const today = todayInBrazil();
  const monthLabel = "últimos 30 dias";
  const [{ data: rawStores, error: storesError }, snapshot] = await Promise.all([
    selectAllPages<DirectoryStore>(
      (from, to) =>
        client
          .from("stores")
          .select(
            "id, name, slug, active, created_at, person_type, cnpj, owner_cpf, legal_name, segment, responsible_name, responsible_phone, whatsapp, phone, email, postal_code, address_line, address_number, city, state, payout_method, parent_store_id",
          )
          .order("name")
          .order("id")
          .range(from, to),
      Infinity,
    ),
    Promise.resolve()
      .then(() => client.rpc("operator_store_directory_snapshot", { p_since: addDays(today, -30) }))
      .catch(() => null),
  ]);
  const stores = rawStores ?? [];
  const savedFilters = await loadOperatorListFilters(client, "lojas", user.id);
  const parsedMetrics = directoryMetrics.safeParse(snapshot?.error ? null : snapshot?.data);
  const knownIds = new Set(stores.map((store) => store.id));
  const metricRows = parsedMetrics.success ? parsedMetrics.data.filter((metric) => knownIds.has(metric.store_id)) : [];
  const metrics = new Map(metricRows.map((metric) => [metric.store_id, metric]));
  const performanceUnavailable =
    Boolean(storesError) || !parsedMetrics.success || metrics.size !== metricRows.length || metrics.size !== stores.length;
  const search = queryText(params.q);
  const normalized = search
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
  const documentSearch = normalizeStoreDocumentSearch(search);
  const searched = stores.filter(
    (store) =>
      !normalized ||
      `${store.name} ${store.city ?? ""} ${store.state ?? ""}`
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR")
        .includes(normalized) ||
      (documentSearch.length >= 8 && normalizeStoreDocumentSearch(store.cnpj).includes(documentSearch)),
  );
  const tab = params.aba === "vendas" ? "vendas" : "lojas";
  const health = (store: DirectoryStore) => {
    const metric = metrics.get(store.id);
    const alerts = storeAlerts({
      active: store.active,
      blocked: metric?.blocked ?? null,
      hasPayout: Boolean(store.payout_method),
      missingFields: registrationMissing(store).length,
      openCents: metric?.overdue_cents ?? 0,
      overdueCents: metric?.overdue_cents ?? 0,
      sold30Cents: metric ? metric.sold_cents : Infinity,
      createdOn: (store.created_at ?? today).slice(0, 10),
      today,
    });
    const level = storeHealthLevel(alerts);
    return { alerts, level: level === "critical" ? "critical" : level === "attention" ? "attention" : "ok" } as const;
  };
  const filterLabels: Record<string, string> = {
    todas: "Todas",
    atencao: "Atenção",
    bloqueadas: "Bloqueadas",
    semconta: "Sem conta",
    incompleto: "Cadastro incompleto",
    vencido: "Com atraso",
    semvendas: "Sem vendas",
    inativas: "Inativas",
  };
  const filter = Object.hasOwn(filterLabels, params.filtro ?? "") ? params.filtro! : "todas";
  const matchesFilter = (store: DirectoryStore) => {
    const metric = metrics.get(store.id);
    const alertKeys = health(store).alerts.map((alert) => alert.key);
    if (filter === "atencao") return store.active && alertKeys.length > 0;
    if (filter === "bloqueadas") return metric?.blocked === true;
    if (filter === "semconta") return store.active && alertKeys.includes("no_payout");
    if (filter === "incompleto") return store.active && alertKeys.includes("incomplete");
    if (filter === "vencido") return alertKeys.includes("overdue") || alertKeys.includes("overdue_high");
    if (filter === "semvendas") return alertKeys.includes("no_sales");
    if (filter === "inativas") return !store.active;
    return true;
  };
  const filtered = searched.filter(matchesFilter);
  const order = ["nome", "atencao", "vendido", "atraso", "aberto"].includes(params.ordem ?? "") ? params.ordem! : "nome";
  const alertCount = (store: DirectoryStore) => health(store).alerts.length;
  const orderValues: Record<string, (store: DirectoryStore) => number | string> = {
    nome: (store) => store.name.toLocaleLowerCase("pt-BR"),
    atencao: (store) => -alertCount(store),
    vendido: (store) => -(metrics.get(store.id)?.sold_cents ?? -1),
    atraso: (store) => -(metrics.get(store.id)?.overdue_cents ?? -1),
    aberto: (store) => -(metrics.get(store.id)?.open_count ?? -1),
  };
  const ordered =
    tab === "vendas"
      ? [...filtered].sort((a, b) => Number(metrics.get(b.id)?.sold_cents ?? -1) - Number(metrics.get(a.id)?.sold_cents ?? -1))
      : [...filtered].sort((a, b) => {
          const av = orderValues[order](a);
          const bv = orderValues[order](b);
          return typeof av === "string" && typeof bv === "string" ? av.localeCompare(bv, "pt-BR") : Number(av) - Number(bv);
        });
  const maxSold = Math.max(...ordered.map((store) => Number(metrics.get(store.id)?.sold_cents ?? 0)), 0);
  const byId = new Map(stores.map((store) => [store.id, store]));
  const baseQuery = (extra: Record<string, string | undefined> = {}) => {
    const query = new URLSearchParams();
    if (search) query.set("q", search);
    if (tab !== "lojas") query.set("aba", tab);
    if (filter !== "todas") query.set("filtro", filter);
    if (order !== "nome") query.set("ordem", order);
    for (const [key, value] of Object.entries(extra)) if (value) query.set(key, value);
    return `/operador/lojas${query.size ? `?${query.toString()}` : ""}`;
  };
  const selected = params.abrir ? byId.get(params.abrir) : undefined;
  const row = (store: DirectoryStore) => {
    const metric = metrics.get(store.id);
    const unavailable = performanceUnavailable || !metric;
    const { level } = health(store);
    const blocked = metric?.blocked === true;
    const status = unavailable ? (
      <span className="badge b-orange">Financeiro indisponível</span>
    ) : blocked ? (
      <span className="badge b-red">Bloqueada por atraso na adesão</span>
    ) : store.active ? (
      <span className="badge b-green">Ativa</span>
    ) : (
      <span className="badge">Inativa</span>
    );
    const location = [locationOf(store), `desde ${sinceLabel(store.created_at ?? today)}`].filter(Boolean).join(" · ");
    if (tab === "vendas") {
      const sold = metric?.sold_cents ?? null;
      return (
        <tr key={store.id}>
          <td>
            <div className="cell-main">{store.name}</div>
            <div className="cell-sub">{locationOf(store)}</div>
          </td>
          <td style={{ minWidth: 220 }}>
            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${sold == null || maxSold === 0 ? 0 : Math.round((sold / maxSold) * 100)}%` }}
              />
            </div>
          </td>
          <td className="r strong">{money(sold, unavailable)}</td>
          <td className="r">—</td>
          <td className="r">—</td>
          <td>
            <div className="row-actions">
              <Link className="btn btn-sm" href={baseQuery({ abrir: store.id })}>
                Ver ficha
              </Link>
            </div>
          </td>
        </tr>
      );
    }
    return (
      <tr key={store.id} data-open="loja">
        <td>
          <div className="cell-main">{store.name}</div>
          <div className="cell-sub">{location}</div>
        </td>
        <td className="r">
          <span className="strong">{money(metric?.sold_cents ?? null, unavailable)}</span>
          <div className="cell-sub">vendas no mês</div>
        </td>
        <td className="r">
          <span className="strong">{money(metric?.overdue_cents ?? null, unavailable)}</span>
          <div className="cell-sub">inadimplência</div>
        </td>
        <td>{healthBadge(level)}</td>
        <td>{status}</td>
        <td>
          <div className="row-actions">
            <Link className="btn btn-sm btn-primary" href={baseQuery({ abrir: store.id })}>
              Ver ficha
            </Link>
            <details className="op-menu">
              <summary className="btn btn-sm">
                Mais <Icon name="chevD" size={13} />
              </summary>
              <div className="menu">
                <Link href={operatorStoreHref(store.id, { voltar: params.voltar })}>Ver ficha completa</Link>
                <Link href={`/operador/suporte?loja=${encodeURIComponent(store.id)}#novo`}>Abrir chamado</Link>
                <Link href={`/operador/mensagens?loja=${encodeURIComponent(store.id)}`}>Enviar mensagem</Link>
                <div className="menu-sep" />
                <Link href={operatorStoreRegistrationHref(store.id, params.voltar)}>Editar cadastro</Link>
                {store.active ? (
                  <Link className="danger" href={`${operatorStoreHref(store.id, { voltar: params.voltar })}#status`}>
                    Desativar loja
                  </Link>
                ) : (
                  <Link href={`${operatorStoreHref(store.id, { voltar: params.voltar })}#status`}>Ativar loja</Link>
                )}
              </div>
            </details>
          </div>
        </td>
      </tr>
    );
  };
  return (
    <AdminScreen>
      <AdminHeading
        title="Lojas"
        description="A rede inteira num lugar: vendas, inadimplência e saúde de cada loja. A ficha completa abre no painel, sem sair da lista."
        actions={
          canReviewSignups && (
            <Link className="btn btn-primary" href="/operador/lojas/nova">
              <Icon name="plus" size={15} />
              Nova loja
            </Link>
          )
        }
      />
      {params.erro && <AdminAlert tone="danger">Não foi possível concluir a ação.</AdminAlert>}
      {performanceUnavailable && (
        <ErrorNote retry>
          Não foi possível carregar todos os indicadores da rede. Atualize a página para recuperar os dados financeiros.
        </ErrorNote>
      )}
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Visões da rede">
            <Link className={`tab${tab === "lojas" ? " active" : ""}`} href={baseQuery({ aba: undefined })}>
              Lojas <span className="t-count">{stores.length}</span>
            </Link>
            <Link className={`tab${tab === "vendas" ? " active" : ""}`} href={baseQuery({ aba: "vendas" })}>
              Vendas da rede
            </Link>
          </nav>
          <span style={{ flex: 1 }} />
          <form action="/operador/lojas" method="get" role="search">
            <label className="search-box">
              <Icon name="search" size={15} />
              <span className="sr-only">Filtrar nesta lista</span>
              <input className="input" name="q" defaultValue={search} placeholder="Loja ou cidade" />
            </label>
          </form>
        </AdminBar>
        <div className="a2-bar" role="group" aria-label="Filtros da rede">
          <form action="/operador/lojas" method="get" className="inline-actions">
            <input type="hidden" name="q" value={search} />
            <input type="hidden" name="aba" value={tab === "vendas" ? "vendas" : ""} />
            <label>
              Situação
              <select name="filtro" defaultValue={filter}>
                {Object.entries(filterLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ordenar por
              <select name="ordem" defaultValue={order}>
                <option value="nome">Nome</option>
                <option value="atencao">Atenção</option>
                <option value="vendido">Vendido</option>
                <option value="atraso">Atraso</option>
                <option value="aberto">Em aberto</option>
              </select>
            </label>
            <button className="btn btn-sm" type="submit">
              Aplicar
            </button>
            {(filter !== "todas" || order !== "nome") && (
              <Link className="btn btn-sm" href={baseQuery({ filtro: undefined, ordem: undefined })}>
                Limpar
              </Link>
            )}
          </form>
        </div>
        <OperatorListSavedFilters
          scope="lojas"
          current={[params.filtro ? `filtro=${params.filtro}` : "", params.ordem ? `ordem=${params.ordem}` : ""].filter(Boolean).join("&")}
          saved={savedFilters}
          storeNames={new Map(stores.map((store) => [store.id, store.name]))}
          searching={Boolean(search)}
          feedback={typeof params.filtro_salvo === "string" ? params.filtro_salvo : undefined}
        />
        {ordered.length > 0 ? (
          <AdminTable label="Lojas" scroll>
            <thead>
              <tr>
                {tab === "vendas" ? (
                  <>
                    <th>Loja</th>
                    <th>Participação</th>
                    <th className="r">Vendido nos {monthLabel}</th>
                    <th className="r">Vendas</th>
                    <th className="r">Ticket médio</th>
                    <th className="r">Ação</th>
                  </>
                ) : (
                  <>
                    <th>Loja</th>
                    <th className="r">Vendas nos {monthLabel}</th>
                    <th className="r">Inadimplência</th>
                    <th>Saúde</th>
                    <th>Situação</th>
                    <th className="r">Ação</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>{ordered.map(row)}</tbody>
          </AdminTable>
        ) : (
          <div className="a2-pad">
            <div className="empty">
              <h3>Nenhuma loja com essa busca</h3>
              <p>Confira o nome ou a cidade e tente de novo.</p>
            </div>
          </div>
        )}
        {ordered.length > 0 && (
          <div className="table-foot">
            <span>
              {tab === "vendas" ? (
                <>
                  Total da rede em {monthLabel}:{" "}
                  <b>
                    {money(
                      ordered.reduce((total, store) => total + Number(metrics.get(store.id)?.sold_cents ?? 0), 0),
                      performanceUnavailable,
                    )}
                  </b>
                </>
              ) : (
                <>Saúde junta inadimplência, mensalidade em dia e volume de vendas.</>
              )}
            </span>
          </div>
        )}
      </AdminPanel>
      {selected &&
        (() => {
          const metric = metrics.get(selected.id);
          const unavailable = performanceUnavailable || !metric;
          const { alerts, level } = health(selected);
          const branches = stores.filter((store) => store.parent_store_id === selected.id).map((store) => store.name);
          const closeHref = baseQuery();
          return (
            <>
              <Link className="overlay open" href={closeHref} aria-label="Fechar ficha" />
              <aside className="drawer open" role="dialog" aria-modal="true" aria-label={`Ficha de ${selected.name}`}>
                <div className="drawer-head">
                  <div>
                    <h2>{selected.name}</h2>
                    <p>
                      {locationOf(selected)} · parceira desde {sinceLabel(selected.created_at)}
                    </p>
                  </div>
                  <Link href={closeHref} aria-label="Fechar">
                    ×
                  </Link>
                </div>
                <div className="drawer-body">
                  <div className="d-section">
                    <h3>Dados</h3>
                    {kv([
                      ["Cidade", locationOf(selected) || "—"],
                      [`Vendas nos ${monthLabel}`, <>{money(metric?.sold_cents ?? null, unavailable)} em — vendas</>],
                      ["Inadimplência", unavailable ? "indisponível" : "—"],
                      ["Filiais", branches.length ? branches.join(" · ") : "Nenhuma filial cadastrada"],
                    ])}
                  </div>
                  <div className="d-section">
                    <h3>Saúde da loja</h3>
                    {alerts.length ? (
                      <div className="mini-list">
                        {alerts.map((alert) => (
                          <div className="mini-row" key={alert.key}>
                            <span style={{ flex: 1 }}>{alert.label}</span>
                            {healthBadge(level)}
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="muted">Nenhum alerta registrado para esta loja.</p>
                    )}
                  </div>
                  <div className="d-section">
                    <h3>Conta Pix e taxas</h3>
                    {kv([
                      ["Chave Pix", selected.payout_method ? "Cadastrada" : "Não cadastrada"],
                      ["Taxa por venda", "—"],
                      ["Mensalidade", "—"],
                    ])}
                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      <Link
                        className="btn btn-sm"
                        href={`${operatorStoreHref(selected.id, { aba: "config", voltar: params.voltar })}#conta`}
                      >
                        Configurar recebimento
                      </Link>
                      <Link className="btn btn-sm" href="/operador/mensalidades">
                        Ver mensalidade
                      </Link>
                    </div>
                  </div>
                  <div className="d-section">
                    <h3>Notas internas</h3>
                    <p className="muted">As notas e alterações ficam na ficha completa da loja.</p>
                  </div>
                </div>
                <div className="drawer-foot">
                  <Link className="btn btn-primary" href={operatorStoreHref(selected.id, { voltar: params.voltar })}>
                    Abrir ficha completa
                  </Link>
                  <Link className="btn" href={`/operador/suporte?loja=${encodeURIComponent(selected.id)}#novo`}>
                    Abrir chamado
                  </Link>
                  {selected.active ? (
                    <Link className="btn btn-soft-red" href={`${operatorStoreHref(selected.id, { voltar: params.voltar })}#status`}>
                      Desativar loja
                    </Link>
                  ) : (
                    <Link className="btn btn-green" href={`${operatorStoreHref(selected.id, { voltar: params.voltar })}#status`}>
                      Ativar loja
                    </Link>
                  )}
                </div>
              </aside>
            </>
          );
        })()}
    </AdminScreen>
  );
}
