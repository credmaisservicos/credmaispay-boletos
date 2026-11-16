"use client";

import { useActionState } from "react";
import { createIdentityLink, type IdentityLinkState } from "@/app/actions/identity";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";

/** The customer can optionally capture a face beside document review; the result never decides credit. */
export function IdentityLinkForm({ applicationId, canCapture }: { applicationId: string; canCapture: boolean }) {
  const [state, action, pending] = useActionState<IdentityLinkState, FormData>(createIdentityLink, {});
  return <div className="grid gap-2">
    <p className="status-explainer">Conferência facial opcional nesta etapa, antes da decisão e da venda. O cliente abre o link, lê o aviso e autoriza a câmera; resultado inconclusivo ou indisponibilidade não bloqueiam a análise. A comparação auxilia a equipe e não decide o crédito. Pedir outro link invalida o anterior.</p>
    {!canCapture && <p className="form-microcopy">Para comparar o rosto com o RG/CNH, envie a identificação como foto JPG ou PNG. O PDF continua aceito para conferência documental, sem comparação facial.</p>}
    {state.url && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] p-3">
      <PixQr value={state.url} label="QR code para captura opcional de identidade" />
      <div><strong>Peça ao próprio cliente para abrir este link</strong><p className="form-microcopy">Válido por 30 minutos e usado uma vez. Um novo link invalida o anterior.</p><CopyButton value={state.url} label="Copiar link facial" /></div>
    </div>}
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <form action={action} className="inline-actions">
      <input type="hidden" name="application_id" value={applicationId} />
      <button className="button-secondary !min-h-9" type="submit" disabled={pending || !canCapture}>{pending ? "Gerando link…" : state.url ? "Gerar novo link facial" : "Solicitar conferência facial"}</button>
    </form>
  </div>;
}
