import { formatDateTime } from "@/lib/ui/labels";
import type { RequestEvent } from "@/lib/customer/request-details";
import { SensitiveText } from "@/app/cliente/(app)/sensitive-text";
import type { ReactNode } from "react";

const LABELS: Record<string, string> = { message: "Mensagem", answer: "Resposta", closed: "Pedido encerrado", reopened: "Pedido reaberto", cancelled: "Pedido cancelado" };

export function CustomerRequestHistory({ events, customer = false, total = events.length, open, children }: { events: RequestEvent[]; customer?: boolean; total?: number; open?: boolean; children?: ReactNode }) {
  if (!total) return null;
  return <details open={open || undefined} className={customer ? "capp-faq" : "mt-3"}><summary className="disclosure-button">Histórico do atendimento ({total})</summary>{children}<ol className="request-history">
    {[...events].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)).map((event) => <li key={event.id}><strong>{LABELS[event.event_type] ?? "Atualização"} · {event.actor_kind === "customer" ? "Cliente" : event.actor_kind === "operator" ? "CredCompras" : "Sistema"}</strong><small>{formatDateTime(event.created_at)}</small>{event.body && <p>{customer ? <SensitiveText>{event.body}</SensitiveText> : event.body}</p>}</li>)}
  </ol></details>;
}
