"use client";

import { useActionState, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { IntegrationDialog, IntegrationLauncher } from "./integration-dialog";
import { installStoreWebhook } from "./actions";

export function WebhookInstallForm({ unitId, replace }: { unitId: string; replace: boolean }) {
  return <IntegrationLauncher label={replace ? "Substituir webhook" : "Configurar webhook"}>
    {(requestId, close) => <WebhookFields unitId={unitId} requestId={requestId} replace={replace} close={close} />}
  </IntegrationLauncher>;
}

function WebhookFields({ unitId, requestId, replace, close }: {
  unitId: string;
  requestId: string;
  replace: boolean;
  close: () => void;
}) {
  const [state, action, pending] = useActionState(installStoreWebhook, {});
  const [url, setUrl] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  if (state.secret) return <IntegrationDialog title="Webhook configurado" close={close}
    description="Copie o segredo e guarde-o no sistema que recebe as entregas.">
    <label className="form-field">Segredo de assinatura
      <input value={state.secret} readOnly spellCheck={false} autoComplete="off" className="font-mono" />
    </label>
    <p className="text-sm text-muted">O painel exibe este segredo uma única vez.</p>
    <div className="chronicle-header-actions">
      <CopyButton value={state.secret} label="Copiar segredo" className="button-primary" />
      <button className="button-secondary" type="button" onClick={close}>Concluir</button>
    </div>
  </IntegrationDialog>;

  return <IntegrationDialog title={replace ? "Substituir webhook" : "Configurar webhook"} close={close} pending={pending}
    description="Escolha o endereço que recebe os eventos da unidade.">
  <form className="grid gap-4" action={action}>
    <input type="hidden" name="unidade" value={unitId} />
    <input type="hidden" name="pedido" value={requestId} />
    <label className="form-field">URL de recebimento
      <input type="url" name="url" value={url} required disabled={pending} maxLength={2048} autoComplete="off" spellCheck={false}
        aria-describedby="webhook-url-hint" onChange={event => { setUrl(event.target.value); setConfirmed(false); }} />
    </label>
    <p id="webhook-url-hint" className="text-sm text-muted">Use uma URL HTTPS pública na porta 443.</p>
    {replace && <p>A substituição interrompe as entregas pendentes do destino atual e gera um novo segredo.</p>}
    <label className="flex items-start gap-2">
      <input type="checkbox" name="confirmar" required disabled={pending} checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
      Confirmo a URL informada como destino dos eventos desta unidade.
    </label>
    {state.error && <p className="form-error" role="alert">{state.error}</p>}
    <div className="inline-actions">
      <button className="button-primary" type="submit" disabled={pending || !confirmed}>
        {pending ? "Validando e salvando…" : replace ? "Confirmar substituição" : "Salvar webhook"}
      </button>
      <button className="button-secondary" type="button" disabled={pending} onClick={close}>Cancelar</button>
    </div>
  </form>
  </IntegrationDialog>;
}
