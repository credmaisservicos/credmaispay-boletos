"use client";

import { useActionState } from "react";
import { createIdentityLink, type IdentityLinkState } from "@/app/actions/identity";

/** Button that issues the customer's capture link; the link is shown once, here, and replaces any previous one. */
export function IdentityLinkForm({ applicationId, hasLive }: { applicationId: string; hasLive: boolean }) {
  const [state, action, pending] = useActionState<IdentityLinkState, FormData>(createIdentityLink, {});
  return <form action={action} className="boleto-form">
    <input type="hidden" name="application_id" value={applicationId} />
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    {state.url && <p className="info-banner" role="status">Envie este link só ao próprio cliente (vale 30 minutos e funciona uma vez): <input readOnly value={state.url} onFocus={(event) => event.currentTarget.select()} aria-label="Link de captura" style={{ width: "100%" }} /></p>}
    <button className="button-secondary !min-h-9" type="submit" disabled={pending}>{pending ? "Gerando…" : hasLive || state.url ? "Gerar novo link (invalida o anterior)" : "Gerar link de captura"}</button>
  </form>;
}
