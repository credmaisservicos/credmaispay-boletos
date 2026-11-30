import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { verifiedFactor } from "@/components/account-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { recentMfa } from "@/lib/auth/step-up";
import { stepUpHref } from "@/lib/auth/step-up-target";
import { isPreviewMode } from "@/lib/preview/client";
import { API_KEY_SCOPES, STORE_INTEGRATIONS_PATH, type ApiKeyScope } from "@/lib/store/api-keys";
import { requireStore } from "@/lib/store/context";
import { storeWebhookKey } from "@/lib/store/webhook-key";
import type { Database } from "@/lib/supabase/database.types";
import { formatDateTime, formatMonth } from "@/lib/ui/labels";
import { revokeStoreApiKey } from "./actions";
import { KeyIssueForm } from "./key-issue-form";
import { WebhooksSection } from "./webhooks-section";

export const metadata: Metadata = { title: "Integrações · CredMaisPay" };

type Key = Database["public"]["Functions"]["list_store_api_keys"]["Returns"][number];
const errors: Record<string, string> = {
  unidade: "A unidade ativa mudou. Confira as chaves desta unidade.",
  confirmar: "Confirme a revogação e tente novamente.",
  revogar: "Não foi possível revogar a chave.",
};

export default async function StoreIntegrationsPage({ searchParams }: {
  searchParams: Promise<{ erro?: string; chave?: string; webhook?: string; webhook_erro?: string }>;
}) {
  const [context, demo, params] = await Promise.all([requireStore(true), isPreviewMode(), searchParams]);
  const { client, storeName, storeId, membership, user, blocked, billingCheckError } = context;
  if (membership.role !== "store_admin") redirect("/loja?permissao=1");
  const hasFactor = Boolean(verifiedFactor(user.factors) || verifiedFactor(user.factors, "phone"));
  const environment = process.env.STORE_API_ENVIRONMENT;
  const apiEnvironment = environment === "test" || environment === "live" ? environment : null;
  const baseUrl = (() => { try { return new URL(process.env.APP_URL ?? "").origin; } catch { return null; } })();
  const webhookEnvironment = !demo && (environment === "test" || environment === "live") && storeWebhookKey() ? environment : null;
  const [result, usageResult, claims, webhookEndpoints, webhookDeliveries] = await Promise.all([
    demo ? null : client.rpc("list_store_api_keys", { p_store_id: storeId }),
    demo ? null : client.rpc("get_store_api_monthly_usage", { p_store_id: storeId }),
    !demo && hasFactor ? client.auth.getClaims().catch(() => null) : null,
    webhookEnvironment ? client.rpc("list_store_webhooks", { p_store_id: storeId }) : null,
    webhookEnvironment ? client.rpc("list_store_webhook_deliveries", { p_store_id: storeId }) : null,
  ]);
  const confirmed = !claims?.error && Boolean(claims?.data?.claims && recentMfa(claims.data.claims));
  const keys: Key[] = result?.data ?? [];
  const usage = usageResult?.data?.[0];
  const error = typeof params.erro === "string" && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>{storeName} · Minha loja</p><h1>Integrações</h1>
      <p>Conecte o sistema da loja (ERP, PDV ou CRM): crie uma chave, guarde-a em local seguro e siga a documentação.</p></div>
      <Link className="button-secondary" href="/desenvolvedores">Documentação da API</Link></header>
    {demo ? <p className="ob-card">Entre na sua loja para gerenciar chaves de API.</p> : <>
      {error && <ErrorNote>{error}</ErrorNote>}
      {params.chave === "revogada" && <p role="status">Chave revogada.</p>}
      <section className="ob-card grid gap-3" aria-labelledby="api-monthly-usage">
        <h2 id="api-monthly-usage">Uso mensal da API</h2>
        {usage ? <>
          <p className="text-sm text-muted">Chamadas contabilizadas para o limite em {formatMonth(usage.month_start)}.</p>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div><dt>Produção</dt><dd className="text-xl font-semibold tabular-nums">{usage.live_requests.toLocaleString("pt-BR")}</dd></div>
            <div><dt>Homologação</dt><dd className="text-xl font-semibold tabular-nums">{usage.test_requests.toLocaleString("pt-BR")}</dd></div>
          </dl>
        </> : <ErrorNote retry>Não foi possível consultar o uso da API.</ErrorNote>}
      </section>
      <section className="ob-card grid gap-3">
        <h2>Chaves de API</h2>
        {!hasFactor ? <p>Ative a verificação em duas etapas em <Link className="row-subtle-link" href="/loja/conta">Minha conta</Link> para criar ou revogar chaves.</p>
          : !confirmed ? <div><Link className="button-primary" href={stepUpHref(STORE_INTEGRATIONS_PATH)}>Confirmar código para gerenciar chaves</Link></div>
            : blocked || billingCheckError ? <ErrorNote>A criação de chaves depende da liberação da unidade.</ErrorNote>
              : !apiEnvironment || !baseUrl ? <ErrorNote>A API não está disponível neste endereço.</ErrorNote>
                : <div><KeyIssueForm key={storeId} unitId={storeId} environment={apiEnvironment} baseUrl={baseUrl} /></div>}
        {result?.error ? <ErrorNote retry>Não foi possível consultar as chaves.</ErrorNote>
          : keys.length === 0 ? <p className="text-sm text-muted">Nenhuma chave criada nesta unidade.</p>
            : <ul>{keys.map((key) => <li key={key.id} className="grid gap-2 border-t border-[var(--line)] py-3">
              <h3 className="font-semibold">{key.name}</h3>
              <p><code>{key.prefix}…</code> · {key.environment === "test" ? "Homologação" : "Produção"}</p>
              <p className="text-sm">{key.scopes.map((scope) => API_KEY_SCOPES[scope as ApiKeyScope] ?? scope).join(" · ")}</p>
              <p className="text-sm text-muted">Criada em {formatDateTime(key.created_at)} · {key.last_used_at ? `Último uso em ${formatDateTime(key.last_used_at)}` : "Ainda sem uso"}</p>
              {key.revoked_at ? <p className="text-sm">Revogada em {formatDateTime(key.revoked_at)}</p>
                : confirmed && <div><ConfirmAction action={revokeStoreApiKey} hidden={{ unidade: storeId, chave: key.id }}
                  label="Revogar chave" warning={`A revogação da chave de ${key.name} é definitiva.`}
                  confirmationName="confirmar" confirmLabel="Confirmo a revogação desta chave." /></div>}
            </li>)}</ul>}
      </section>
      {webhookEnvironment && <WebhooksSection unitId={storeId} environment={webhookEnvironment} hasFactor={hasFactor} confirmed={confirmed}
        billingAvailable={!blocked && !billingCheckError} endpoints={webhookEndpoints} deliveries={webhookDeliveries}
        notice={params.webhook} errorCode={params.webhook_erro} />}
    </>}
  </div>;
}
