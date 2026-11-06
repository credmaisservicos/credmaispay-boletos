import type { ContactChangeSummary } from "@/lib/customer/contact-verification";

export function CustomerContactHistory({ history, operator = false }: { history: ContactChangeSummary[]; operator?: boolean }) {
  if (!history.length) return null;
  return <details className={operator ? "mt-3" : "capp-faq"}><summary className="disclosure-button">Últimas trocas de contato ({history.length})</summary><ol className="request-history">{history.map((change) => <li key={change.id}>
    <strong>{change.channel === "phone" ? "Telefone" : "E-mail"} · {change.target}</strong><small>{new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(change.created_at))} · {change.requires_old ? "Solicitada pelo cliente" : "Recuperação pelo administrador"}</small>
    <span>{change.status === "verified" ? "Confirmado" : change.status === "cancelled" ? "Cancelado" : change.expired ? "Expirado" : change.delivery !== "accepted" ? "Envio sem confirmação" : "Aguardando confirmação"}</span>
    {operator && change.reason && <p>Motivo: {change.reason}<br />Conferência: {({ documento_presencial: "Documento presencial", video_documento: "Vídeo e documento", atendimento_documentado: "Atendimento documentado" } as Record<string, string>)[change.verification_method ?? ""] ?? "—"}<br />Prova: {change.evidence_reference}<br />Administrador: {change.actor_id}</p>}
  </li>)}</ol></details>;
}
