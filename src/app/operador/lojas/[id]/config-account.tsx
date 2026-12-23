import Link from "next/link";
import { setStoreActive } from "@/app/actions/applications";
import { setStorePayoutDestination } from "@/app/actions/payments";
import { ConfirmAction } from "@/components/confirm-action";
import { operatorStoreHref } from "@/lib/operator/store-directory.mjs";
import { formatDay } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";
import { setStoreUnblock } from "@/app/actions/improvements";
import { ErrorNote } from "@/components/ui";
import { type StoreView, Data } from "./store-view";

export function ConfigAccount({ view }: { view: StoreView }) {
  const { store, query, blocked, payoutAccountError, parentStore, controls, canAdmin, canFinance, today, unblockActive, messages, voltar } =
    view;
  return (
    <>
      <section className="osd-card" id="conta">
        <h2>Conta de recebimento das antecipações</h2>
        {query.repasse && (
          <div className="info-banner" role="status">
            Conta de recebimento salva.
          </div>
        )}
        {query.erro === "repasse" && <ErrorNote>{messages.repasse}</ErrorNote>}
        {query.erro === "repasse-em-envio" && (
          <ErrorNote>
            Há uma antecipação com segundo aval na fila de envio ou em processamento. Aguarde o resultado para alterar a conta.
          </ErrorNote>
        )}
        <p>
          A CredCompras antecipa à loja o valor da venda menos a comissão, por Pix, a partir de 24 h do aceite do contrato, com a entrada
          confirmada quando exigida.
        </p>
        {store.parent_store_id ? (
          <p className="osd-muted">
            Esta filial recebe pela chave Pix da matriz.{" "}
            {parentStore && (
              <Link className="table-link" href={operatorStoreHref(parentStore.id, { aba: "config", voltar }, "#conta")}>
                Ver conta de recebimento de {parentStore.name}
              </Link>
            )}
          </p>
        ) : payoutAccountError ? (
          <ErrorNote retry>Não foi possível consultar a conta de recebimento.</ErrorNote>
        ) : store.payout_destination ? (
          <div className="osd-muted">
            <p>
              {store.payout_method === "pix" ? "Chave Pix cadastrada" : "Conta CredCompras cadastrada"} · ••••
              {store.payout_destination.slice(-4)}
            </p>
            <p>O responsável por administrar a loja inicia a troca no painel de antecipações da loja.</p>
            {canFinance && (
              <Link className="table-link" href="/operador/financeiro/contas-pix">
                Consultar solicitações de troca
              </Link>
            )}
          </div>
        ) : !canAdmin ? (
          <p className="osd-muted">O administrador cadastra a primeira conta de recebimento.</p>
        ) : (
          <form action={setStorePayoutDestination} className="osd-form">
            <input type="hidden" name="store_id" value={store.id} />
            {voltar !== undefined && <input type="hidden" name="voltar" value={voltar} />}
            <div className="form-field">
              <label htmlFor="payout-method">Forma de envio da antecipação</label>
              <select id="payout-method" name="payout_method" defaultValue={store.payout_method ?? "transfer"}>
                <option value="transfer">Conta Asaas vinculada (WalletId)</option>
                <option value="pix">Pix para a chave da loja</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="payout-destination">WalletId Asaas ou chave Pix</label>
              <input id="payout-destination" name="payout_destination" required minLength={2} maxLength={140} autoComplete="off" />
            </div>
            <div className="form-field">
              <label htmlFor="payout-key-type">Tipo da chave Pix</label>
              <select id="payout-key-type" name="payout_pix_key_type" defaultValue={store.payout_pix_key_type ?? ""}>
                <option value="">Não se aplica (transferência)</option>
                <option value="CNPJ">CNPJ</option>
                <option value="CPF">CPF</option>
                <option value="EMAIL">E-mail</option>
                <option value="PHONE">Telefone</option>
                <option value="RANDOM">Chave aleatória</option>
              </select>
              <small className="form-microcopy">Obrigatório só para Pix.</small>
            </div>
            <label className="cancel-confirm">
              <input type="checkbox" required /> Conferi a conta com a loja. As próximas antecipações vão para ela.
            </label>
            <button className="a2-button is-primary" type="submit">
              Salvar conta de recebimento
            </button>
          </form>
        )}
      </section>
      {(blocked === true || unblockActive) && (
        <section className={`osd-card ${unblockActive ? "" : "action-card"}`}>
          <h2>Bloqueio por taxa de adesão em atraso</h2>
          <p>
            {unblockActive
              ? `Desbloqueada temporariamente até ${formatDay(controls!.unblocked_until!)}${controls?.unblock_reason ? ` (${controls.unblock_reason})` : ""}.`
              : "A loja está bloqueada e só acessa Mensalidade e Suporte."}
          </p>
          {canFinance && (
            <form action={setStoreUnblock} className="osd-form">
              <input type="hidden" name="store_id" value={store.id} />
              {!unblockActive && (
                <>
                  <div className="form-field">
                    <label htmlFor="unblock-until">Liberar até</label>
                    <input id="unblock-until" name="until" type="date" min={today} max={addDays(today, 30)} required />
                  </div>
                  <div className="form-field">
                    <label htmlFor="unblock-reason">Motivo</label>
                    <input
                      id="unblock-reason"
                      name="reason"
                      minLength={5}
                      maxLength={300}
                      required
                      placeholder="Ex.: pagamento combinado para sexta"
                    />
                  </div>
                  <button className="a2-button is-primary" type="submit">
                    Desbloquear temporariamente
                  </button>
                </>
              )}
              {unblockActive && (
                <button className="a2-button is-secondary" type="submit" name="end" value="1">
                  Encerrar desbloqueio agora
                </button>
              )}
            </form>
          )}
        </section>
      )}
      <section className="osd-card" id="status">
        <h2>Status da loja</h2>
        <p>
          {store.active ? "Usuários ativos podem entrar e operar esta loja." : "A loja está suspensa e seus usuários não podem entrar."}
        </p>
        {store.active && blocked === true && (
          <p className="decision-reason mt-3" role="alert">
            Bloqueada: adesão em atraso. A loja só acessa a página de mensalidade até o pagamento ser confirmado (Pix, boleto ou baixa
            manual em Mensalidades).
          </p>
        )}
        <div className="detail-data-grid">
          <Data label="Nome" value={store.name} />
          <Data label="Identificador" value={store.slug} />
          <Data
            label="Cadastrada em"
            value={new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium" }).format(new Date(store.created_at))}
          />
        </div>
        <div className="mt-4">
          {!canAdmin ? (
            <p className="osd-muted">Só administradores suspendem ou reativam lojas.</p>
          ) : store.active ? (
            <ConfirmAction
              action={setStoreActive}
              hidden={{ store_id: store.id, active: "false" }}
              label="Suspender loja"
              warning="Todos os usuários da loja perdem o acesso até a reativação."
              confirmLabel="Confirmo a suspensão"
            >
              <label>
                Motivo (fica no histórico da loja)
                <input name="reason" required minLength={5} maxLength={300} placeholder="Ex.: pedido do responsável, suspeita de fraude" />
              </label>
            </ConfirmAction>
          ) : (
            <form action={setStoreActive} className="osd-form">
              <input type="hidden" name="store_id" value={store.id} />
              <input type="hidden" name="active" value="true" />
              <div className="form-field">
                <label htmlFor="reactivate-reason">Motivo (opcional)</label>
                <input id="reactivate-reason" name="reason" maxLength={300} placeholder="Ex.: pendência resolvida" />
              </div>
              <div>
                <button className="a2-button is-secondary" type="submit">
                  Reativar loja
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </>
  );
}
