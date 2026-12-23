import Link from "next/link";
import { operatorStoreHref } from "@/lib/operator/store-directory.mjs";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { ErrorNote } from "@/components/ui";
import { LineChart, SegmentBar } from "@/components/charts";
import { MonthBars } from "@/components/month-bars";
import { StoreRiskOverview } from "./store-risk-overview";
import { type StoreView } from "./store-view";

export function OverviewTab({ view }: { view: StoreView }) {
  const {
    store,
    openFee,
    openFeeError,
    branches,
    branchesError,
    controls,
    money,
    moneyError,
    ceiling,
    risk,
    canAdmin,
    tab,
    missing,
    soldCents,
    paidOut,
    toPay,
    storeMonths,
    voltar,
    tabHref,
    inviteHref,
    alerts,
    level,
    fix,
    overdueFee,
  } = view;
  return (
    <>
      {tab === "visao" && (
        <div className="fc-overview">
          <section className={`osd-card fc-health is-${level}`} aria-labelledby="fc-health-title">
            <h2 id="fc-health-title">Pendências da loja</h2>
            {!alerts.length && !overdueFee && !openFeeError && risk?.delinquency && (
              <p className="osd-muted">Nenhuma pendência registrada.</p>
            )}
            {(alerts.length > 0 || overdueFee) && (
              <ul className="fc-alerts">
                {alerts.map((alert) => (
                  <li key={alert.key} className={`is-${alert.tone}`}>
                    <span>
                      <b>{alert.label}</b>
                      {alert.key === "incomplete" && missing.length > 0 && <small>Falta: {missing.join(", ")}.</small>}
                      {alert.key === "no_payout" && <small>As antecipações aguardam uma conta de recebimento.</small>}
                    </span>
                    {fix[alert.key] && (
                      <Link className="a2-button is-secondary" href={fix[alert.key]![0]}>
                        {fix[alert.key]![1]}
                      </Link>
                    )}
                  </li>
                ))}
                {overdueFee && openFee && (
                  <li className="is-bad">
                    <span>
                      <b>{openFee.kind === "setup" ? "Taxa de adesão em atraso" : "Mensalidade em atraso"}</b>
                      <small>
                        {formatCents(Number(openFee.amount_cents))} · Venceu em {formatDay(openFee.due_on)}
                      </small>
                    </span>
                    <Link className="a2-button is-secondary" href={`${tabHref("config")}#mensalidade`}>
                      Ver fatura
                    </Link>
                  </li>
                )}
              </ul>
            )}
            {openFeeError && <ErrorNote retry>Não foi possível consultar a mensalidade em aberto.</ErrorNote>}
          </section>
          {risk && (
            <StoreRiskOverview
              storeId={store.id}
              risk={risk}
              ceiling={ceiling}
              settingsHref={canAdmin ? `${tabHref("config")}#carteira` : undefined}
            />
          )}
          {(branchesError || Boolean(branches?.length)) && (
            <section id="rede" className="osd-card" aria-labelledby="fc-branches-title">
              <div className="osd-head">
                <h2 id="fc-branches-title">Filiais {branches?.length ? `(${branches.length})` : ""}</h2>
                {inviteHref && (
                  <Link className="a2-button is-secondary" href={inviteHref}>
                    Convidar filial
                  </Link>
                )}
              </div>
              {branchesError ? (
                <ErrorNote retry>Não foi possível consultar as filiais.</ErrorNote>
              ) : (
                <ul className="osd-list">
                  {(branches ?? []).map((branch) => {
                    const address = [branch.address_line, branch.address_number].filter(Boolean).join(", ") || branch.slug;
                    const place = [branch.city, branch.state].filter(Boolean).join("/");
                    return (
                      <li key={branch.id}>
                        <Link href={operatorStoreHref(branch.id, { voltar })}>
                          <span className="osd-text">
                            <strong>{branch.name}</strong>
                            <small>{[address, place].filter(Boolean).join(" · ")}</small>
                          </span>
                          <span className={`osd-status-badge ${branch.active ? "is-active" : "is-inactive"}`}>
                            {branch.active ? "Ativa" : "Suspensa"}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
          <details className="osd-card fc-more">
            <summary>Indicadores e gráficos</summary>
            <div className="fc-more-content">
              {moneyError && <ErrorNote retry>Não foi possível consultar o total vendido e as antecipações.</ErrorNote>}
              <LineChart
                title="Vendido por mês"
                caption={
                  money ? `${formatCents(soldCents)} em ${Number(money.sale_count).toLocaleString("pt-BR")} venda(s)` : "Vendas da loja"
                }
                legend="Vendido"
                points={storeMonths.map((row) => ({ key: row.key, label: row.label, value: row.sold, display: formatCents(row.sold) }))}
              />
              {!moneyError && (
                <SegmentBar
                  title="Antecipações da loja"
                  parts={[
                    { label: "Já antecipado", value: paidOut, display: formatCents(paidOut), color: "var(--chart-2)" },
                    { label: "A enviar", value: toPay, display: formatCents(toPay), color: "var(--chart-3)" },
                  ]}
                />
              )}
              <MonthBars
                title="Vencido por mês"
                caption="Parcelas em aberto, pelo mês em que venceram"
                points={storeMonths.map((row) => ({
                  key: row.key,
                  label: row.label,
                  value: row.overdue,
                  display: formatCents(row.overdue),
                }))}
              />
            </div>
          </details>
          <details className="osd-card fc-more">
            <summary>Atalhos desta loja</summary>
            <nav className="osd-links" aria-label="Atalhos desta loja">
              {controls?.internal_notes?.trim() && (
                <Link className="a2-button is-secondary" href={`${tabHref("config")}#notas`}>
                  Ver notas internas
                </Link>
              )}
              {inviteHref && !branches?.length && !branchesError && (
                <Link className="a2-button is-secondary" href={inviteHref}>
                  Convidar filial
                </Link>
              )}
              {(
                [
                  [`/operador/solicitacoes?loja=${store.id}`, "Solicitações"],
                  [`/operador/fila?loja=${store.id}`, "Fila de análise"],
                  [`/operador/cobrancas?loja=${store.id}`, "Cobranças"],
                  [`/operador/repasses?loja=${store.id}`, "Antecipações"],
                  [`/operador/mensalidades?loja=${store.id}&filtro=todas`, "Mensalidades"],
                ] as const
              ).map(([href, title]) => (
                <Link key={href} className="a2-button is-secondary" href={href}>
                  {title}
                </Link>
              ))}
            </nav>
          </details>
        </div>
      )}
    </>
  );
}
