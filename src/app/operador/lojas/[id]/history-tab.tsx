import { AUDIT_EVENT_LABELS, formatDateTime } from "@/lib/ui/labels";
import { type StoreView } from "./store-view";

export function HistoryTab({ view }: { view: StoreView }) {
  const { activity, blockHistory, tab } = view;
  return (
    <>
      {tab === "historico" && (
        <div className="fc-grid is-even">
          <section className="osd-card">
            <div className="osd-head">
              <div>
                <h2>Atividade da loja</h2>
                <p>Solicitações, vendas, acessos e alterações nesta loja, do mais recente ao mais antigo.</p>
              </div>
            </div>
            {!activity || activity.length === 0 ? (
              <p className="osd-muted">Nenhum evento registrado.</p>
            ) : (
              <ol className="fc-timeline">
                {activity.map((event, index) => (
                  <li key={`${event.event_type}-${index}`}>
                    <strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
                    <small>{formatDateTime(event.created_at)}</small>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <section className="osd-card">
            <div className="osd-head">
              <div>
                <h2>Bloqueio e status</h2>
                <p>Suspensões, bloqueios e mensalidades pagas, com o motivo quando houve.</p>
              </div>
            </div>
            {(blockHistory ?? []).length === 0 ? (
              <p className="osd-muted">Nenhuma suspensão, bloqueio ou pagamento de mensalidade registrado.</p>
            ) : (
              <ol className="fc-timeline">
                {(blockHistory ?? []).map((event, index) => (
                  <li key={`${event.event_type}-${index}`}>
                    <strong>{AUDIT_EVENT_LABELS[event.event_type] ?? event.event_type}</strong>
                    <small>{formatDateTime(event.created_at)}</small>
                    {typeof event.details?.reason === "string" && <span>{event.details.reason}</span>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      )}
    </>
  );
}
