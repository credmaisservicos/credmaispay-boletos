import Link from "next/link";
import { adjustStoreCredit } from "@/app/actions/bureau";
import { AdminEmpty, AdminPagination } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { formatCents } from "@/lib/ui/labels";
import { type BureauView, OpIcon, STORE_PAGE_SIZE } from "./bureau-view";

export function BureauWallets({ view }: { view: BureauView }) {
  const {
    isAdmin,
    month,
    query,
    sampleError,
    balanceError,
    perStore,
    balanceOf,
    lowLimit,
    consultsOf,
    storeTotal,
    currentStorePage,
    visibleWalletStores,
    storePageHref,
  } = view;
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <form className="search-box" method="get" action="/operador/consultas">
            <OpIcon name="search" size={15} />
            <input className="input" name="q" defaultValue={query} placeholder="Buscar loja" />
            {month && <input type="hidden" name="mes" value={month} />}
          </form>
          <span style={{ flex: 1 }} />
        </div>
        {visibleWalletStores.length === 0 ? (
          <AdminEmpty title="Nenhuma loja com essa busca" description="Confira o nome e tente de novo." />
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Saldo e consultas por loja</caption>
              <thead>
                <tr>
                  <th className="check-cell">
                    <span className="screen-reader-only">Selecionar</span>
                  </th>
                  <th>Loja</th>
                  <th className="r">Consultas no mês</th>
                  <th className="r">Gasto no mês</th>
                  <th className="r">Saldo</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {visibleWalletStores.map((store) => {
                  const balance = balanceOf.get(store.id);
                  const low = balance != null && balance < lowLimit(store.id);
                  const consults = consultsOf(store.id);
                  const cost = perStore.get(store.id)?.cost ?? 0;
                  return (
                    <tr key={store.id}>
                      <td className="check-cell">
                        <input type="checkbox" aria-label={`Selecionar ${store.name}`} />
                      </td>
                      <td>
                        <div className="cell-main">
                          <Link href={`/operador/lojas/${store.id}`}>{store.name}</Link>
                        </div>
                        <div className="cell-sub">—</div>
                      </td>
                      <td className="r">{sampleError ? "—" : consults}</td>
                      <td className="r">{sampleError ? "—" : formatCents(cost)}</td>
                      <td className="r">
                        <span className="strong" style={low ? { color: "var(--red)" } : undefined}>
                          {balanceError || balance == null ? "—" : formatCents(balance)}
                        </span>
                        {low && (
                          <div className="cell-sub" style={{ color: "var(--red)" }}>
                            saldo baixo
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="row-actions">
                          {isAdmin && (
                            <details className="a2-inline-action">
                              <summary className="btn btn-sm btn-primary">Ajustar saldo</summary>
                              <form action={adjustStoreCredit}>
                                <input type="hidden" name="store_id" value={store.id} />
                                <label className="a2-field">
                                  Valor (R$; negativo para tirar)
                                  <input name="amount" required placeholder="50,00 ou -50,00" />
                                </label>
                                <label className="a2-field">
                                  Motivo
                                  <input name="reason" required minLength={3} maxLength={300} />
                                </label>
                                <AdminSubmit className="a2-button">Registrar ajuste</AdminSubmit>
                              </form>
                            </details>
                          )}
                          <details className="op-menu">
                            <summary className="btn btn-sm">
                              Mais <OpIcon name="chevD" size={13} />
                            </summary>
                            <div className="menu">
                              <Link href={`/operador/lojas/${store.id}`}>Abrir ficha da loja</Link>
                              <Link href={`/operador/consultas?mes=${month}&loja=${store.id}#cs-historico`}>Ver extrato</Link>
                              {isAdmin && (
                                <form action={adjustStoreCredit}>
                                  <input type="hidden" name="store_id" value={store.id} />
                                  <label className="a2-field">
                                    Valor (R$)
                                    <input name="amount" required placeholder="50,00 ou -50,00" />
                                  </label>
                                  <label className="a2-field">
                                    Motivo
                                    <input name="reason" required minLength={3} maxLength={300} />
                                  </label>
                                  <button type="submit">Registrar ajuste</button>
                                </form>
                              )}
                            </div>
                          </details>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="table-foot">Saldo zerado bloqueia novas consultas da loja até a recarga.</div>
        {storeTotal > STORE_PAGE_SIZE && (
          <AdminPagination
            page={currentStorePage}
            count={storeTotal}
            pageSize={STORE_PAGE_SIZE}
            href={storePageHref}
            label="Páginas das lojas"
          />
        )}
      </div>
    </>
  );
}
