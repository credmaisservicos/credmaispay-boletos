import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";
import { settingsHref } from "../sections";
import { RolloutForm } from "./rollout-form";

const path = settingsHref("funcoes-em-teste");
const stateLabels = { off: "Desligada", pilot: "Em piloto", on: "Todas as unidades" } as const;
type State = keyof typeof stateLabels;
type Flag = { key: string; description: string; state: State; revision: number };
type Snapshot = { state: State; stores: string[] };
type HistoryEntry = { id: string; created_at: string; actor_id: string | null; details: { before: Snapshot; after: Snapshot } };
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

async function loadPilotStores(client: SupabaseClient, key: string) {
  const pageSize = 1000;
  const stores: string[] = [];
  let cursor: string | undefined;
  do {
    let query = client.from("feature_flag_stores").select("store_id").eq("flag_key", key).order("store_id");
    if (cursor) query = query.gt("store_id", cursor);
    const { data, error } = await query.limit(pageSize);
    if (error) return { data: null, error };
    const ids = (data ?? []).map(row => row.store_id as string);
    stores.push(...ids);
    cursor = ids.length === pageSize ? ids.at(-1) : undefined;
  } while (cursor);
  return { data: stores, error: null };
}

export default async function FeatureFlagsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const { data, error } = await client.from("feature_flags").select("key, description, state, revision").order("key");
  const flags = (data ?? []) as Flag[];
  const flag = flags.find(item => item.key === params.funcao) ?? flags[0];
  const extra = flag ? await Promise.all([
    loadOperatorStoreOptions(client, "pilot"),
    loadPilotStores(client, flag.key),
    client.from("security_events").select("id, created_at, actor_id, details").eq("event_type", "feature_flag.changed")
      .eq("details->>key", flag.key).order("created_at", { ascending: false }).limit(30),
  ]) : null;
  const units = extra?.[0].data ?? [];
  const activeIds = new Set(units.map(unit => unit.id));
  const selected = (extra?.[1].data ?? []).filter(id => activeIds.has(id));
  const changes = (extra?.[2].data ?? []) as unknown as HistoryEntry[];
  const team = changes.length > 0 ? await client.rpc("operator_team") : null;
  const operators = new Map<string, string>(((team?.data ?? []) as { user_id: string; email: string }[]).map(row => [row.user_id, row.email]));
  const storeNames = new Map(units.map(unit => [unit.id, unit.name]));
  const summary = (snapshot: Snapshot) => snapshot.state === "pilot"
    ? `Em piloto (${snapshot.stores.length} ${snapshot.stores.length === 1 ? "unidade" : "unidades"})` : stateLabels[snapshot.state];

  return <div className="grid gap-4">
    <SettingsPageHeading section="funcoes-em-teste" />
    {params.salvo && <p className="info-banner" role="status">Disponibilidade atualizada.</p>}
    {params.erro && <p className="form-error" role="alert">{params.erro === "alterada"
      ? "Outra pessoa alterou esta função. Confira a configuração atual antes de salvar."
      : params.erro === "unidades" ? "Escolha pelo menos uma unidade ativa para o piloto."
        : "Não foi possível atualizar a disponibilidade. Tente novamente."}</p>}
    {error ? <p className="form-error" role="alert">Não foi possível carregar as funções em teste.</p>
      : !flag ? <p className="status-explainer">Nenhuma função disponível para piloto.</p>
        : <>
          {flags.length > 1 && <nav className="flex flex-wrap gap-2" aria-label="Funções em teste">
            {flags.map(item => <Link key={item.key} className={item.key === flag.key ? "button-primary" : "button-secondary"}
              aria-current={item.key === flag.key ? "page" : undefined} href={`${path}?funcao=${item.key}`}>{item.description}</Link>)}
          </nav>}
          <div><h2>{flag.description}</h2><p className="status-explainer">{stateLabels[flag.state]}</p></div>
          {extra?.[0].error || extra?.[1].error ? <p className="form-error" role="alert">Não foi possível carregar as unidades do piloto.</p>
            : <RolloutForm key={`${flag.key}:${flag.revision}`} name={flag.key} state={flag.state} revision={flag.revision} stores={units} selected={selected} />}
          <section className="detail-card" aria-labelledby="rollout-history">
            <h2 id="rollout-history">Histórico das alterações</h2>
            {extra?.[2].error ? <p className="form-error" role="alert">Não foi possível carregar o histórico.</p>
              : changes.length === 0 ? <p className="status-explainer">Nenhuma alteração registrada.</p>
                : <ul className="action-list">{changes.map(change => <li className="action-item" key={change.id}>
                  <div className="min-w-0">
                    <strong>{summary(change.details.before)} → {summary(change.details.after)}</strong>
                    <small>{date.format(new Date(change.created_at))} · {change.actor_id ? operators.get(change.actor_id) ?? `Usuário …${change.actor_id.slice(-6)}` : "Sistema"}</small>
                    {change.details.after.stores.length > 0 && <details><summary className="disclosure-button">Unidades escolhidas</summary>
                      <ul className="ml-4 list-disc">{change.details.after.stores.map(id => <li key={id}>{storeNames.get(id) ?? `Unidade …${id.slice(-6)}`}</li>)}</ul>
                    </details>}
                  </div>
                </li>)}</ul>}
          </section>
        </>}
  </div>;
}
