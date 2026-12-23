import { withdrawAgreementProposal } from "@/app/actions/operator-edits";
import { ConfirmAction } from "@/components/confirm-action";
import { CollectionContactForm, CollectionHistory } from "@/components/billing/collection-contact";
import { sendCollectionNow } from "@/app/actions/collection-send";
import { confirmAgreementProposal, notifyStoreAboutLateCustomer } from "@/app/actions/wave2";
import { TaskQuickAdd } from "@/components/operator/task-quick-add";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { type DetailView } from "./detail-view";

export function BillingTab({ view }: { view: DetailView }) {
  const { application, query, sale, canFinance, tab, today, proposals, contacts, ledger } = view;
  return (
    <>
      {tab === "cobranca" && sale && (
        <>
          {ledger}
          <div className="sd-grid">
            <div className="sd-col">
              {sale && (
                <section className="detail-card" id="cobranca">
                  <h2>Cobrança: histórico de contatos</h2>
                  <p>Ligações, mensagens e promessas de pagamento registradas pela equipe. A loja não vê este histórico.</p>
                  {query.cobranca === "enviada" && (
                    <p className="info-banner" role="status">
                      Cobrança enviada por {query.via}.
                    </p>
                  )}
                  {query.cobranca === "falhou" && (
                    <p className="form-error" role="alert">
                      Não foi enviada: {query.motivo}.
                    </p>
                  )}
                  {query.proposta === "retirada" && (
                    <p className="info-banner" role="status">
                      Proposta retirada. O cliente não pode mais aceitá-la.
                    </p>
                  )}
                  {query.proposta && query.proposta !== "retirada" && (
                    <p className="info-banner" role="status">
                      Proposta enviada ao cliente (app, WhatsApp e e-mail). Quando ele aceitar, você recebe um aviso e confirma aqui.
                    </p>
                  )}
                  {query.erro === "proposta" && (
                    <p className="form-error" role="alert">
                      Não foi possível criar o acordo da proposta (confira se as parcelas ainda estão em aberto e se não há outro acordo
                      ativo).
                    </p>
                  )}
                  {(proposals ?? [])
                    .filter((row) => ["pending", "accepted"].includes(row.status))
                    .map((row) => (
                      <div key={row.id} className="status-explainer">
                        Proposta {row.status === "accepted" ? <strong>aceita pelo cliente</strong> : "aguardando o cliente"}:{" "}
                        {row.entry_cents > 0 ? `entrada ${formatCents(Number(row.entry_cents))} + ` : ""}
                        {row.installment_count}x {formatCents(Number(row.part_cents))} · total {formatCents(Number(row.total_cents))} · 1ª
                        em {formatDay(row.first_due_on)}
                        {row.status === "pending" && canFinance && (
                          <div className="mt-1">
                            <ConfirmAction
                              action={withdrawAgreementProposal}
                              hidden={{ id: row.id, return_to: `/operador/solicitacoes/${application.id}` }}
                              label="Retirar proposta"
                              warning="O cliente não consegue mais aceitar esta proposta. Fica registrado na auditoria."
                              confirmLabel="Confirmo a retirada da proposta"
                            >
                              <label>
                                Motivo (obrigatório)
                                <input name="reason" required minLength={3} maxLength={300} />
                              </label>
                            </ConfirmAction>
                          </div>
                        )}
                        {row.status === "accepted" && (
                          <form action={confirmAgreementProposal} className="mt-1">
                            <input type="hidden" name="id" value={row.id} />
                            <input type="hidden" name="back" value={`/operador/solicitacoes/${application.id}`} />
                            <button className="a2-button is-primary" type="submit">
                              Criar o acordo aceito
                            </button>
                          </form>
                        )}
                      </div>
                    ))}
                  {sale.status === "active" && (
                    <form action={sendCollectionNow} className="inline-actions mb-3">
                      <input type="hidden" name="sale_id" value={sale.id} />
                      <input type="hidden" name="return_to" value={`/operador/solicitacoes/${application.id}#cobranca`} />
                      <button className="a2-button is-primary" type="submit" name="channel" value="whatsapp">
                        Cobrar agora no WhatsApp
                      </button>
                      <button className="a2-button is-secondary" type="submit" name="channel" value="email">
                        Cobrar por e-mail
                      </button>
                      {canFinance && (
                        <>
                          <a className="a2-button is-secondary" href={`/operador/cobranca/carta?venda=${sale.id}`}>
                            Carta (PDF)
                          </a>
                          <a className="a2-button is-secondary" href={`/operador/cobranca/carta?venda=${sale.id}&tipo=notificacao`}>
                            Notificação extrajudicial
                          </a>
                        </>
                      )}
                    </form>
                  )}
                  {sale.status === "active" && (
                    <form action={notifyStoreAboutLateCustomer} className="mb-3">
                      <input type="hidden" name="application_id" value={application.id} />
                      <button className="table-link" type="submit">
                        Avisar a loja sobre o atraso (mensagem na conversa)
                      </button>
                    </form>
                  )}
                  {canFinance && (
                    <div className="mb-3">
                      <CollectionContactForm saleId={sale.id} returnTo={`/operador/solicitacoes/${application.id}`} today={today} />
                    </div>
                  )}
                  <CollectionHistory contacts={contacts} canManage={canFinance} returnTo={`/operador/solicitacoes/${application.id}`} />
                </section>
              )}
            </div>
            <aside className="sd-col">
              <TaskQuickAdd
                applicationId={application.id}
                saleId={sale?.id}
                back={`/operador/solicitacoes/${application.id}?aba=cobranca`}
              />
            </aside>
          </div>
        </>
      )}
    </>
  );
}
