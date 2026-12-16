import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireOperatorPermission } from "@/lib/operator/context";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { settingsHref } from "../sections";
import { AdminFeatureRolloutForm } from "@/components/operator/admin-feature-rollout";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import type { SettingsSearchParams } from "../settings-page-heading";

const path = settingsHref("funcoes-em-teste");
const stateLabels = { off: "Desligada", pilot: "Em piloto", on: "Todas as unidades" } as const;
type State = keyof typeof stateLabels;
type Flag = { key: string; description: string; state: State; revision: number };
type Snapshot = { state: State; stores: string[] };
type HistoryEntry = { id: string; created_at: string; actor_id: string | null; details: { before: Snapshot; after: Snapshot } };
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

async function loadPilotStores(client: SupabaseClient, key: string) {
  const pageSize = 1000; const stores: string[] = []; let cursor: string | undefined;
  do {
    let query = client.from("feature_flag_stores").select("store_id").eq("flag_key", key).order("store_id");
    if (cursor) query = query.gt("store_id", cursor);
    const { data, error } = await query.limit(pageSize);
    if (error) return { data: null, error };
    const ids = (data ?? []).map((row) => row.store_id as string); stores.push(...ids); cursor = ids.length === pageSize ? ids.at(-1) : undefined;
  } while (cursor);
  return { data: stores, error: null };
}

export default async function FeatureFlagsPage({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const { data, error } = await client.from("feature_flags").select("key, description, state, revision").order("key");
  const flags = (data ?? []) as Flag[];
  const flag = flags.find((item) => item.key === params.funcao) ?? flags[0];
  const extra = flag ? await Promise.all([loadOperatorStoreOptions(client, "pilot"), loadPilotStores(client, flag.key), client.from("security_events").select("id, created_at, actor_id, details").eq("event_type", "feature_flag.changed").eq("details->>key", flag.key).order("created_at", { ascending: false }).limit(30)]) : null;
  const units = extra?.[0].data ?? [];
  const activeIds = new Set(units.map((unit) => unit.id));
  const selected = (extra?.[1].data ?? []).filter((id) => activeIds.has(id));
  const changes = (extra?.[2].data ?? []) as unknown as HistoryEntry[];
  const team = changes.length ? await client.rpc("operator_team") : null;
  const operators = new Map<string, string>(((team?.data ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const storeNames = new Map(units.map((unit) => [unit.id, unit.name]));
  const summary = (snapshot: Snapshot) => snapshot.state === "pilot" ? `Piloto · ${snapshot.stores.length} unidade(s)` : stateLabels[snapshot.state];
  return <AdminScreen>
    <AdminHeading eyebrow="Configurações" title="Funções em teste" description="Libere funcionalidades novas para unidades selecionadas ou para toda a operação." />
    {params.salvo && <AdminAlert tone="success">Disponibilidade atualizada.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "alterada" ? "Outra pessoa mudou esta função. Confira o estado atual e tente de novo." : params.erro === "unidades" ? "Selecione ao menos uma unidade para iniciar o piloto." : "Não foi possível atualizar a disponibilidade."}</AdminAlert>}
    {error ? <AdminAlert tone="danger">Não foi possível carregar as funções.</AdminAlert> : !flag ? <AdminAlert tone="info">Nenhuma função está disponível para piloto.</AdminAlert> : <>
      {flags.length > 1 && <nav className="a2-flag-nav" aria-label="Funções"><span>Escolha uma função</span>{flags.map((item) => <Link key={item.key} href={`${path}?funcao=${item.key}`} aria-current={item.key === flag.key ? "page" : undefined}>{item.description}</Link>)}</nav>}
      <AdminPanel title={flag.description} description={`Estado atual: ${stateLabels[flag.state]}`}>
        {extra?.[0].error || extra?.[1].error ? <AdminAlert tone="danger">Não foi possível carregar as unidades do piloto.</AdminAlert> : <AdminFeatureRolloutForm key={`${flag.key}:${flag.revision}`} name={flag.key} state={flag.state} revision={flag.revision} stores={units} selected={selected} />}
      </AdminPanel>
      <AdminPanel title="Alterações recentes" description="As últimas 30 mudanças desta função, com o conjunto de unidades selecionadas.">
        {extra?.[2].error ? <AdminAlert tone="danger">Não foi possível carregar o histórico.</AdminAlert> : !changes.length ? <p className="a2-empty">Nenhuma alteração registrada.</p> : <AdminTable label="Histórico das funções"><thead><tr><th>Data</th><th>Responsável</th><th>Antes</th><th>Depois</th></tr></thead><tbody>{changes.map((change) => <tr key={change.id}><td>{date.format(new Date(change.created_at))}</td><td>{change.actor_id ? operators.get(change.actor_id) ?? `Usuário …${change.actor_id.slice(-6)}` : "Sistema"}</td><td>{summary(change.details.before)}</td><td><strong>{summary(change.details.after)}</strong>{change.details.after.stores.length > 0 && <details><summary>Unidades incluídas</summary><ul>{change.details.after.stores.map((id) => <li key={id}>{storeNames.get(id) ?? `Unidade …${id.slice(-6)}`}</li>)}</ul></details>}</td></tr>)}</tbody></AdminTable>}
      </AdminPanel>
    </>}
  </AdminScreen>;
}
