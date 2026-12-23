import { saveStoreFees, setStoreCommissionInPrice } from "@/app/actions/compliance";
import { percentText } from "@/lib/billing/late-charges";
import { ConfirmAction } from "@/components/confirm-action";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { saveStoreCreditPortfolio } from "@/app/actions/improvements";
import { ErrorNote } from "@/components/ui";
import { type StoreView } from "./store-view";

export function ConfigTerms({ view }: { view: StoreView }) {
  const { commissionInPrice, commissionInPriceError, store, query, billing, ceiling, canAdmin, portfolio, feeCard } = view;
  return (
    <>
      {feeCard}
      {canAdmin && (
        <section className="osd-card" id="carteira">
          <h2>Teto da carteira da loja</h2>
          {query.carteira && (
            <p className="info-banner" role="status">
              Teto da carteira salvo.
            </p>
          )}
          {query.erro === "carteira" && <ErrorNote>Não foi possível salvar o teto. Confira o valor e tente novamente.</ErrorNote>}
          <p>
            Compras acima do teto seguem para decisão humana.
            {portfolio ? ` Principal em aberto ${formatCents(portfolio.open_cents)}.` : ""}
          </p>
          {ceiling?.kind === "unavailable" ? (
            <ErrorNote retry>Não foi possível consultar o teto vigente.</ErrorNote>
          ) : (
            <form action={saveStoreCreditPortfolio} className="osd-form">
              <input type="hidden" name="store_id" value={store.id} />
              <div className="form-field">
                <label htmlFor="store-credit-portfolio">Teto (R$)</label>
                <input
                  id="store-credit-portfolio"
                  name="limit"
                  inputMode="decimal"
                  defaultValue={portfolio ? (portfolio.limit_cents / 100).toFixed(2).replace(".", ",") : ""}
                />
                <small className="form-microcopy">Deixe vazio para retirar o teto desta unidade.</small>
              </div>
              <button type="submit" className="a2-button is-primary">
                Salvar teto da carteira
              </button>
            </form>
          )}
        </section>
      )}
      <section className="osd-card" id="condicoes">
        <h2>Condições desta loja</h2>
        <p>
          Em uso: comissão {percentText(store.commission_rate_bps ?? billing?.commission_rate_bps ?? 0)}, mensalidade{" "}
          {(store.monthly_fee_cents ?? billing?.monthly_fee_cents) === 0
            ? "R$ 0,00 (isenta)"
            : formatCents(Number(store.monthly_fee_cents ?? billing?.monthly_fee_cents ?? 0))}{" "}
          e setup{" "}
          {(store.setup_fee_cents ?? billing?.setup_fee_cents) === 0
            ? "R$ 0,00 (isento)"
            : formatCents(Number(store.setup_fee_cents ?? billing?.setup_fee_cents ?? 0))}
          {store.monthly_fee_since ? ` (mensalidade desde ${formatDay(store.monthly_fee_since)})` : ""}. Padrão da plataforma:{" "}
          {percentText(billing?.commission_rate_bps ?? 0)}, {formatCents(Number(billing?.monthly_fee_cents ?? 0))} por mês e{" "}
          {formatCents(Number(billing?.setup_fee_cents ?? 0))} de setup.
        </p>
        {canAdmin ? (
          <form action={saveStoreFees} className="osd-form">
            <input type="hidden" name="store_id" value={store.id} />
            <div className="form-field">
              <label htmlFor="store-commission">Comissão (%)</label>
              <div className="percent-input">
                <input
                  id="store-commission"
                  name="commission_percent"
                  inputMode="decimal"
                  pattern="\d{1,3}([.,]\d{1,2})?"
                  defaultValue={store.commission_rate_bps == null ? "" : (store.commission_rate_bps / 100).toFixed(2).replace(".", ",")}
                  placeholder={`Padrão: ${(Number(billing?.commission_rate_bps ?? 0) / 100).toFixed(2).replace(".", ",")}`}
                />
                <span>%</span>
              </div>
              <small className="form-microcopy">Vazio = padrão da plataforma. Vale para as próximas vendas.</small>
            </div>
            <div className="form-field">
              <label htmlFor="store-monthly-fee">Mensalidade (R$)</label>
              <input
                id="store-monthly-fee"
                name="monthly_fee"
                inputMode="decimal"
                defaultValue={store.monthly_fee_cents == null ? "" : (Number(store.monthly_fee_cents) / 100).toFixed(2).replace(".", ",")}
                placeholder={`Padrão: ${(Number(billing?.monthly_fee_cents ?? 0) / 100).toFixed(2).replace(".", ",")}`}
              />
              <small className="form-microcopy">Vazio = padrão; 0 = isenta. Vale a partir de hoje.</small>
            </div>
            <div className="form-field">
              <label htmlFor="store-setup-fee">Taxa de setup (R$)</label>
              <input
                id="store-setup-fee"
                name="setup_fee"
                inputMode="decimal"
                defaultValue={store.setup_fee_cents == null ? "" : (Number(store.setup_fee_cents) / 100).toFixed(2).replace(".", ",")}
                placeholder={`Padrão: ${(Number(billing?.setup_fee_cents ?? 0) / 100).toFixed(2).replace(".", ",")}`}
              />
              <small className="form-microcopy">Vazio = padrão da plataforma; 0 = isenta.</small>
            </div>
            <button className="a2-button is-primary" type="submit">
              Salvar condições
            </button>
          </form>
        ) : (
          <p className="osd-muted">Só administradores mudam as condições da loja.</p>
        )}
        <div className="mt-4">
          <h3>Comissão no preço do cliente</h3>
          {commissionInPriceError ? (
            <ErrorNote retry>Não foi possível consultar esta opção.</ErrorNote>
          ) : (
            <>
              <p className="osd-muted">
                {commissionInPrice
                  ? "Ligada: ao criar a solicitação, a loja pode somar a comissão ao preço do cliente e receber o preço à vista inteiro."
                  : "Desligada: a comissão é descontada do valor que a loja recebe."}
              </p>
              {canAdmin && (
                <ConfirmAction
                  action={setStoreCommissionInPrice}
                  hidden={{ store_id: store.id, enabled: commissionInPrice ? "false" : "true" }}
                  label={commissionInPrice ? "Desligar" : "Permitir comissão no preço"}
                  warning={
                    commissionInPrice
                      ? "A loja deixa de poder somar a comissão ao preço nas próximas solicitações. As já enviadas não mudam."
                      : "O cliente passa a pagar o preço com a comissão somada quando a loja marcar essa opção. O contrato mostra o valor financiado. Vale para as próximas solicitações."
                  }
                  confirmLabel={commissionInPrice ? "Confirmo desligar" : "Confirmo permitir"}
                />
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}
