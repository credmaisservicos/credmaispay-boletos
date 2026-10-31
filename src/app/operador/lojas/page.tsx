import Link from "next/link";
import { ArrowRight, Store } from "lucide-react";
import { createStore } from "@/app/actions/applications";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorStoresPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const { client } = await requireOperator();
  const [{ data: stores, error }, { data: memberships }, { data: openApplications }, params] = await Promise.all([
    client.from("stores").select("id, name, slug, active, created_at").order("name", { ascending: true }),
    client.from("user_memberships").select("user_id, store_id, role, active"),
    client.from("applications").select("store_id").in("status", ["submitted", "in_review", "needs_information"]).limit(2000),
    searchParams,
  ]);
  const counts = new Map<string, { users: number; active: number }>();
  for (const membership of memberships ?? []) {
    if (!membership.store_id) continue;
    const count = counts.get(membership.store_id) ?? { users: 0, active: 0 };
    count.users += 1;
    if (membership.active) count.active += 1;
    counts.set(membership.store_id, count);
  }
  // Same rule the store panel enforces (setup overdue beyond the grace period), checked in the database.
  const blockedIds = new Set((await Promise.all((stores ?? []).filter((store) => store.active).map(async (store) => {
    const { data } = await client.rpc("store_billing_block", { p_store_id: store.id });
    return data === true ? store.id : null;
  }))).filter(Boolean));
  const openByStore = new Map<string, number>();
  for (const row of openApplications ?? []) openByStore.set(row.store_id, (openByStore.get(row.store_id) ?? 0) + 1);

  return <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Lojas</h1><p>Cadastre lojas, convide usuários e controle o acesso a cada unidade.</p></div></div>
      {params.erro && <div className="form-error mb-4" role="alert">{({ cadastro: "Não foi possível cadastrar a loja. Verifique nome e identificador e tente novamente.", convite: "Não foi possível enviar o convite. Confira o e-mail e tente novamente.", usuario: "Não foi possível alterar o acesso do usuário.", loja: "Não foi possível alterar a situação da loja." } as Record<string, string>)[params.erro] ?? "Não foi possível concluir a ação."}</div>}
      <div className="detail-main stores-layout">
        <section className="detail-card">
          <div className="form-panel-heading"><span className="form-step"><Store size={15} /></span><div><h2>Cadastrar loja</h2><p>O identificador é usado internamente no sistema.</p></div></div>
          <form action={createStore} className="decision-form">
            <div className="form-field"><label htmlFor="store-name">Nome da loja</label><input id="store-name" name="name" required minLength={2} maxLength={120} placeholder="Ótica Central" /></div>
            <div className="form-field"><label htmlFor="store-slug">Identificador</label><input id="store-slug" name="slug" pattern="[a-z0-9-]{2,120}" placeholder="otica-central (opcional)" /><small className="form-microcopy">Se ficar vazio, o sistema cria um identificador a partir do nome.</small></div>
            <button className="button-primary" type="submit">Cadastrar loja</button>
          </form>
        </section>
        <section className="panel">
          <div className="panel-header"><div><h2>Lojas cadastradas</h2><p>Cada loja só acessa seus próprios clientes, solicitações e repasses.</p></div><span className="count-pill">{stores?.length ?? 0}</span></div>
          {error && <p className="panel-error">Não foi possível carregar as lojas.</p>}
          {!error && stores?.length === 0 && <p className="empty-state">Cadastre a primeira loja para começar.</p>}
          <div className="store-list">
            {(stores ?? []).map((store) => {
              const count = counts.get(store.id) ?? { users: 0, active: 0 };
              return <Link href={`/operador/lojas/${store.id}`} className="store-list-item" key={store.id}>
                <span className="store-avatar"><Store size={17} /></span><span className="store-list-main"><strong>{store.name}</strong><small>{store.slug} · {count.active} de {count.users} usuário{count.users === 1 ? "" : "s"} ativo{count.active === 1 ? "" : "s"}{openByStore.get(store.id) ? ` · ${openByStore.get(store.id)} solicitação(ões) aberta(s)` : ""}</small></span><span className={`status-pill ${!store.active || blockedIds.has(store.id) ? "status-declined" : "status-approved"}`}>{!store.active ? "Suspensa" : blockedIds.has(store.id) ? "Bloqueada (setup)" : "Ativa"}</span><ArrowRight size={15} />
              </Link>;
            })}
          </div>
        </section>
      </div>
  </div>;
}
