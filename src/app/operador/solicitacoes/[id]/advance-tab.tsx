import Link from "next/link";
import { type DetailView } from "./detail-view";

export function AdvanceTab({ view }: { view: DetailView }) {
  const { application, hasAdvance, tab, advance, advanceError } = view;
  return (
    <>
      {tab === "antecipacao" && hasAdvance && (
        <section className="detail-card" id="antecipacao" aria-labelledby="sale-payout-title">
          <h2 id="sale-payout-title">Antecipação desta venda</h2>
          <p>Acompanhe no histórico o pagamento da CredCompras à loja.</p>
          {advanceError && (
            <p className="panel-error" role="alert">
              Não foi possível consultar a referência da transferência.
            </p>
          )}
          <div className="inline-actions">
            <Link
              className="a2-button is-secondary"
              href={`/operador/repasses?${new URLSearchParams({ loja: application.store_id, q: application.protocol })}#historico`}
            >
              Ver antecipação no histórico
            </Link>
            {advance?.provider_transfer_id && (
              <Link
                className="a2-button is-secondary"
                href={`/operador/conciliacao?${new URLSearchParams({ historico: "1", tipo: "payout_event", ref: advance.provider_transfer_id })}`}
              >
                Buscar conferências da transferência
              </Link>
            )}
          </div>
        </section>
      )}
    </>
  );
}
