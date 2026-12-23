import { AUDIT_EVENT_LABELS, DOCUMENT_LABELS, formatDateTime } from "@/lib/ui/labels";
import { type DetailView, DECISION_LABELS } from "./detail-view";

export function HistoryTab({ view }: { view: DetailView }) {
  const { decisions, tab, audit, documentAccess } = view;
  return (
    <>
      {tab === "historico" && (
        <div className="sd-grid is-even">
          <div className="sd-col">
            <section className="detail-card" id="historico">
              <h2>Histórico de atividade</h2>
              <p>Eventos da solicitação para auditoria.</p>
              {(audit ?? []).length === 0 && <p className="text-[13px] text-muted">Nenhum evento registrado.</p>}
              <ol className="timeline">
                {(audit ?? []).map((event) => (
                  <li key={event.id}>
                    <strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
                    <small>{formatDateTime(event.created_at)}</small>
                  </li>
                ))}
              </ol>
              {(decisions ?? []).length > 1 && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-[13px] font-semibold text-muted disclosure-button">Decisões anteriores</summary>
                  <ol className="timeline mt-2">
                    {decisions!.slice(1).map((item) => (
                      <li key={item.id}>
                        <strong>{DECISION_LABELS[item.action] ?? item.action}</strong>
                        {item.reason && <span>{item.reason}</span>}
                        <small>{formatDateTime(item.created_at)}</small>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </section>
          </div>
          <aside className="sd-col">
            <section className="detail-card">
              <h2>Acessos aos documentos</h2>
              <p>Quem abriu cada documento desta solicitação (últimos 200).</p>
              {((documentAccess ?? []) as { accessed_at: string; document_type: string | null; actor: string }[]).length === 0 ? (
                <p className="text-[13px] text-muted">Nenhum acesso registrado.</p>
              ) : (
                <ol className="timeline">
                  {((documentAccess ?? []) as { accessed_at: string; document_type: string | null; actor: string }[]).map((row, index) => (
                    <li key={`${row.accessed_at}-${index}`}>
                      <strong>{row.document_type ? (DOCUMENT_LABELS[row.document_type] ?? row.document_type) : "Documento"}</strong>
                      <span>{row.actor}</span>
                      <small>{formatDateTime(row.accessed_at)}</small>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </aside>
        </div>
      )}
    </>
  );
}
