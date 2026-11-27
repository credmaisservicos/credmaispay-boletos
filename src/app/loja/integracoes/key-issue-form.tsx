"use client";

import { useActionState, useState } from "react";
import { API_KEY_SCOPES } from "@/lib/store/api-keys";
import { issueStoreApiKey } from "./actions";

export function KeyIssueForm({ unitId }: { unitId: string }) {
  const [requestId, setRequestId] = useState<string | null>(null);
  return requestId ? <KeyIssueFields unitId={unitId} requestId={requestId} close={() => setRequestId(null)} />
    : <button className="button-primary" type="button" onClick={() => setRequestId(crypto.randomUUID())}>Nova chave</button>;
}

function KeyIssueFields({ unitId, requestId, close }: { unitId: string; requestId: string; close: () => void }) {
  const [state, action, pending] = useActionState(issueStoreApiKey, {});
  if (state.credential) return <div className="grid gap-3">
    <p role="status">Chave criada. Copie e guarde o valor completo agora. A lista mostra apenas o prefixo.</p>
    <label className="form-field">Chave completa
      <input value={state.credential} readOnly spellCheck={false} autoComplete="off" className="font-mono" />
    </label>
    <div><button className="button-primary" type="button" onClick={close}>Concluir</button></div>
  </div>;

  return <form className="grid gap-4" action={action}>
    <input type="hidden" name="unidade" value={unitId} />
    <input type="hidden" name="pedido" value={requestId} />
    <label className="form-field">Nome da integração
      <input name="nome" required maxLength={80} />
    </label>
    <label className="form-field">Ambiente da chave
      <select name="ambiente" defaultValue="" required>
        <option value="" disabled>Selecione um ambiente</option>
        <option value="test">Homologação</option>
        <option value="live">Produção</option>
      </select>
    </label>
    <fieldset className="grid gap-2">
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
  </form>;
}
