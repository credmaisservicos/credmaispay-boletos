import Link from "next/link";
import { randomUUID } from "node:crypto";
import { BureauConsultForm } from "@/components/bureau/consult-form";
import { AdminAlert, AdminEmpty } from "@/components/operator/admin-ui";
import { type BureauView, CONSULT_ERRORS } from "./bureau-view";

export function BureauNewConsultation({ view }: { view: BureauView }) {
  const { canConsult, params, initialDocument, checkable, catalog, reusable, reuseUnavailable, reusableDays } = view;
  return (
    <>
      {canConsult && catalog && (
        <details id="nova-consulta" className="a2-panel is-pad" open={Boolean(initialDocument || params.erro)}>
          <summary className="section-title">Nova consulta</summary>
          <div className="card-body">
            {checkable &&
              (reuseUnavailable ? (
                <AdminAlert tone="warning">Não foi possível conferir consultas reaproveitáveis para este documento.</AdminAlert>
              ) : reusable ? (
                <AdminAlert tone="success">
                  Este documento tem consulta {reusableDays === 0 ? "de hoje" : `de ${reusableDays} dia(s) atrás`}.{" "}
                  <Link href={`/operador/consultas/${reusable.id}`}>Reaproveitar sem custo</Link>
                </AdminAlert>
              ) : (
                <p className="a2-helptext">Nenhuma consulta concluída deste documento nos últimos 30 dias.</p>
              ))}
            {params.erro && CONSULT_ERRORS[params.erro] && <AdminAlert tone="danger">{CONSULT_ERRORS[params.erro]}</AdminAlert>}
            {!catalog.configured ? (
              <AdminEmpty
                title="Chave do birô não configurada"
                description="A consulta só ficará disponível depois que o administrador configurar o provedor."
              />
            ) : catalog.items.length === 0 ? (
              <AdminEmpty title="Nenhum item disponível" description="O catálogo do provedor não tem itens para este ambiente." />
            ) : (
              <BureauConsultForm
                operator
                items={catalog.items.map((item) => ({ ...item, store_cents: item.price_cents }))}
                balanceCents={0}
                requestNonce={randomUUID()}
                initialDocument={initialDocument}
                bundles={catalog.bundles}
                preview={catalog.preview}
              />
            )}
          </div>
        </details>
      )}
    </>
  );
}
