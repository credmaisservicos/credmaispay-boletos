"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { MAX_REQUEST_FILE_BYTES, REQUEST_ERRORS } from "./request-errors";

type Props = {
  kinds: [string, string][]; purchases: { sale_id: string; label: string }[];
  defaultKind: string; defaultSale: string; defaultMessage?: string;
};

/**
 * New service request. With JS it posts in the background (JSON answer) so a failure keeps the typed text, subject,
 * purchase and chosen file; without JS the form posts to the same route, which redirects back to the page.
 */
export function NewRequestForm({ kinds, purchases, defaultKind, defaultSale, defaultMessage }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState(defaultKind);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get("file");
    if (file instanceof File && file.size > MAX_REQUEST_FILE_BYTES) { setError(REQUEST_ERRORS.too_large); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/cliente/pedido", { method: "POST", body: data, headers: { Accept: "application/json" } });
      const result = await response.json() as { location?: string };
      const location = result.location ?? "";
      const query = new URLSearchParams(location.split("#")[0].split("?")[1] ?? "");
      if (!location.startsWith("/cliente")) throw new Error("bad answer");
      if (query.has("erro")) { setError(REQUEST_ERRORS[query.get("erro") ?? ""] ?? "Não foi possível enviar. Seus dados continuam aqui; tente de novo."); setBusy(false); return; }
      router.push(location);
    } catch {
      setError("Sem conexão. Seus dados continuam aqui; confira a internet e tente de novo.");
      setBusy(false);
    }
  }

  return <form action="/api/cliente/pedido" method="post" encType="multipart/form-data" className="capp-form capp-request-form" onSubmit={submit}>
    <label htmlFor="req-kind">Assunto</label>
    <select id="req-kind" name="kind" value={kind} onChange={(event) => setKind(event.target.value)}>{kinds.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
    <label htmlFor="req-sale">Compra (opcional)</label>
    <select id="req-sale" name="sale_id" defaultValue={defaultSale}><option value="">Nenhuma em especial</option>{purchases.map((purchase) => <option key={purchase.sale_id} value={purchase.sale_id}>{purchase.label}</option>)}</select>
    <label htmlFor="req-message">Mensagem</label>
    <textarea id="req-message" name="message" rows={4} defaultValue={defaultMessage} required minLength={3} maxLength={2000} placeholder={kind === "segunda_via" ? "Informe a parcela ou o vencimento…" : kind === "comprovante" ? "Informe qual pagamento você realizou…" : kind === "renegociacao" ? "Informe qual parcela quer renegociar…" : "Descreva em que podemos ajudar…"} />
    {kind === "comprovante" && <p id="proof-guidance" className="capp-muted">Selecione a compra e anexe um JPG, PNG ou PDF de até 10 MB. Enquanto a CredCompras confere o comprovante, aguarde a resposta antes de pagar novamente.</p>}
    <label className="capp-proof-file">Foto ou PDF do comprovante (opcional, até 10 MB)<input type="file" name="file" aria-describedby={kind === "comprovante" ? "proof-guidance" : undefined} accept="image/jpeg,image/png,application/pdf" /></label>
    {error && <p className="capp-toast is-bad" role="alert">{error}</p>}
    <button className="capp-button" type="submit" disabled={busy}>{busy ? "Enviando…" : "Enviar pedido"}</button>
  </form>;
}
