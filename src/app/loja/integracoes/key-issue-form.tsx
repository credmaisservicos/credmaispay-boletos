"use client";

import { useActionState } from "react";
import { API_KEY_SCOPES } from "@/lib/store/api-keys";
import { CopyButton } from "@/components/copy-button";
import { IntegrationDialog, IntegrationLauncher } from "./integration-dialog";
import { issueStoreApiKey } from "./actions";

type Environment = "test" | "live";

export function KeyIssueForm({ unitId, environment, baseUrl }: { unitId: string; environment: Environment; baseUrl: string }) {
  return <IntegrationLauncher label="Nova chave">
    {(requestId, close) => <KeyIssueFields unitId={unitId} requestId={requestId} environment={environment} baseUrl={baseUrl} close={close} />}
  </IntegrationLauncher>;
}

function KeyIssueFields({ unitId, requestId, environment, baseUrl, close }: {
  unitId: string; requestId: string; environment: Environment; baseUrl: string; close: () => void;
}) {
  const [state, action, pending] = useActionState(issueStoreApiKey, {});
  if (state.credential) return <IntegrationDialog title="Chave criada" close={close}
    description="Copie e guarde o valor completo. A lista de chaves exibe o prefixo.">
    <label className="form-field">Chave completa
      <input value={state.credential} readOnly spellCheck={false} autoComplete="off" className="font-mono" />
    </label>
    <label className="form-field">Teste a chave (lista o catálogo se ela tiver a permissão de consultar produtos)
      <textarea readOnly rows={3} spellCheck={false} className="font-mono text-sm"
        value={`curl -H "Authorization: Bearer ${state.credential}" "${baseUrl}/api/v1/catalogo?desde=2020-01-01T00:00:00-03:00"`} />
    </label>
    <div className="chronicle-header-actions">
      <CopyButton value={state.credential} label="Copiar chave" className="button-primary" />
      <button className="button-secondary" type="button" onClick={close}>Concluir</button>
    </div>
  </IntegrationDialog>;

  return <IntegrationDialog title="Nova chave de API" close={close} pending={pending}
    description={`Chave de ${environment === "live" ? "produção" : "homologação"} para ${baseUrl}.`}>
  <form className="grid gap-4" action={action}>
    <input type="hidden" name="unidade" value={unitId} />
    <input type="hidden" name="pedido" value={requestId} />
    <label className="form-field">Nome da integração
      <input name="nome" required maxLength={80} />
    </label>
    <input type="hidden" name="ambiente" value={environment} />
    <fieldset className="integration-scopes">
      <legend className="font-semibold">Permissões</legend>
      <p className="text-sm text-muted">Marque apenas as ações que a integração precisa executar.</p>
      {Object.entries(API_KEY_SCOPES).map(([id, label]) => <label key={id} className="flex items-center gap-2">
        <input type="checkbox" name="escopo" value={id} /> {label}
      </label>)}
    </fieldset>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    <div className="inline-actions">
      <button className="button-primary" type="submit" disabled={pending}>{pending ? "Criando…" : "Criar chave"}</button>
      <button className="button-secondary" type="button" disabled={pending} onClick={close}>Cancelar</button>
    </div>
  </form>
  </IntegrationDialog>;
}
