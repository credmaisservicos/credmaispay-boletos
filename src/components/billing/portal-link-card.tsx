"use client";

import { useActionState } from "react";
import { ModalAction } from "@/components/modal-action";
import { Link2, MessageCircle } from "lucide-react";
import { createCustomerPortalLink, revokeCustomerPortalLinks, type PortalLinkState } from "@/app/actions/portal";
import { CopyButton } from "@/components/copy-button";

/** Share the customer portal link: generate (once visible), copy, WhatsApp, e-mail, or revoke. */
export function PortalLinkCard({ saleId, customerPhone, active }: {
  saleId: string;
  customerPhone?: string | null;
  active: { createdAt: string; lastViewedAt: string | null; views: number } | null;
}) {
  const [created, create, creating] = useActionState<PortalLinkState, FormData>(createCustomerPortalLink, {});
  const [revoked, revoke, revoking] = useActionState<PortalLinkState, FormData>(revokeCustomerPortalLinks, {});
  const phone = (customerPhone ?? "").replace(/\D/g, "");
  const date = (iso: string) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const whatsapp = created.url && phone ? `https://wa.me/55${phone}?text=${encodeURIComponent(`Olá! Este é o link do seu carnê CredMaisPay, com os boletos e a linha digitável: ${created.url}`)}` : null;

  return <section className="detail-card">
    <h2>Link do cliente</h2>
    <p>Página do cliente com o carnê, os boletos, a linha digitável e o valor atualizado das parcelas. Não mostra CPF nem endereço.</p>
    {active && !created.url && <p className="status-explainer">Link ativo desde {date(active.createdAt)} · {active.views} acesso(s){active.lastViewedAt ? ` · último em ${date(active.lastViewedAt)}` : ""}. Por segurança o endereço só aparece ao gerar; gere de novo para copiar (o anterior para de funcionar).</p>}
    {created.url && <div className="pix-box">
      <label htmlFor={`portal-${saleId}`}>Link do carnê (pessoal)</label>
      <textarea id={`portal-${saleId}`} readOnly value={created.url} rows={2} />
      <div className="inline-actions"><CopyButton value={created.url} label="Copiar link" />{whatsapp && <a className="button-secondary" href={whatsapp} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Enviar no WhatsApp</a>}</div>
      {created.emailed && <small className="text-muted">Enviado também para o e-mail do cliente.</small>}
    </div>}
    {(created.message || revoked.message) && <p className={created.url && !created.message ? "info-banner" : "status-explainer"} role="status">{created.message ?? revoked.message}</p>}
    <form action={create} className="decision-form">
      <input type="hidden" name="sale_id" value={saleId} />
      <label className="cancel-confirm"><input type="checkbox" name="send_email" value="yes" /> Enviar também para o e-mail do cliente</label>
      {active && <label className="cancel-confirm"><input type="checkbox" required /> Confirmo: o link anterior para de funcionar</label>}
      <button className="button-primary" type="submit" disabled={creating}><Link2 size={14} /> {creating ? "Gerando…" : active ? "Gerar novo link" : "Gerar link do cliente"}</button>
    </form>
    {active && <ModalAction label="Revogar link" title="Revogar link do cliente" tone="danger">
      <form action={revoke} className="boleto-form">
        <input type="hidden" name="sale_id" value={saleId} />
        <p className="form-microcopy !m-0">O cliente não consegue mais abrir o carnê pelo link atual.</p>
        <label className="cancel-confirm"><input type="checkbox" required /> Confirmo a revogação do link</label>
        <button className="button-secondary button-danger !min-h-9" type="submit" disabled={revoking}>Revogar link</button>
      </form>
    </ModalAction>}
  </section>;
}
