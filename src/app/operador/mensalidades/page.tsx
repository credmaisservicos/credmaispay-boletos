import Link from "next/link";
import { createStoreFeeCharge, markStoreFeePaid, cancelStoreFee, registerStoreFeeBoleto } from "@/app/actions/fees";
import { correctOpenFee } from "@/app/actions/financial-management";
import { reopenStoreFee } from "@/app/actions/operator-edits";
import { FinancialForm } from "@/components/billing/financial-form";
import { ConfirmAction } from "@/components/confirm-action";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { loadOperatorStoreOptions } from "@/lib/queries/operator-stores";
import { selectAllPages } from "@/lib/queries/batch";
import { FEE_STATUS, feeTitle, formatCents, formatDay, todayInBrazil } from "@/lib/ui/labels";

type OperatorFee = {
  id: string;
  store_id: string;
  kind: string;
  reference_month: string | null;
  amount_cents: number;
  due_on: string;
  status: string;
  paid_method: string | null;
  note: string | null;
  charge_id: string | null;
  charge_requested_at: string | null;
  boleto_url: string | null;
  digitable_line: string | null;
};

export default async function OperatorFeesPage({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; loja?: string; erro?: string; baixa?: string; cancelado?: string }>;
}) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const today = todayInBrazil();
  const requestedFilter = params.filtro;
  const store = params.loja ?? "";
  const month = today.slice(0, 7);
  const feeFields =
    "id,store_id,kind,reference_month,amount_cents,due_on,status,paid_method,note,charge_id,charge_requested_at,boleto_url,digitable_line";
  const loadFees = (allMonths: boolean) =>
    selectAllPages<OperatorFee>((from, to) => {
      let query = client.from("store_fees").select(feeFields);
      if (!allMonths) query = query.eq("reference_month", `${month}-01`);
      query = query.order("due_on").order("id").range(from, to);
      if (store) query = query.eq("store_id", store);
      return query;
    });
  const currentResult = await loadFees(false);
  const currentFees = currentResult.error || currentResult.truncated ? null : currentResult.data;
  const filter = requestedFilter ?? (currentFees?.some((fee) => fee.status === "open" && fee.due_on < today) ? "atrasadas" : "abertas");
  const allFeesResult = filter === "atrasadas" ? await loadFees(true) : currentResult;
  const allFees = allFeesResult.error || allFeesResult.truncated ? null : allFeesResult.data;
  const filteredFees = (allFees ?? []).filter((fee) =>
    filter === "abertas"
      ? fee.status === "open" && fee.due_on >= today
      : filter === "atrasadas"
        ? fee.status === "open" && fee.due_on < today
        : filter === "pagas"
          ? fee.status === "paid"
          : true,
  );
  const fees = allFeesResult.error || allFeesResult.truncated ? null : filteredFees.slice(0, 50);
  const count = allFeesResult.error || allFeesResult.truncated ? null : filteredFees.length;
  const error = Boolean(allFeesResult.error || allFeesResult.truncated);
  const [{ data: stores }] = await Promise.all([loadOperatorStoreOptions(client)]);
  const names = new Map((stores ?? []).map((row) => [row.id, row.name as string]));
  const label = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
  return (
    <>
      <div className="screen-head">
        <div className="titles">
          <h1>Mensalidades</h1>
          <p className="lede">
            O que cada loja paga por mês para usar a CredCompras. Atraso de mensalidade não bloqueia a loja de imediato — primeiro a gente
            cobra.
          </p>
        </div>
      </div>
      {params.erro && <div className="alert danger">Não foi possível concluir a ação. Atualize a página e tente de novo.</div>}
      {params.baixa && <div className="alert success">Pagamento registrado.</div>}
      {params.cancelado && <div className="alert success">Cobrança cancelada.</div>}
      <div className="metrics">
        <div className="metric">
          <div className="m-label">Mensalidades de {label}</div>
          <div className="m-value">
            {currentFees ? formatCents(currentFees.reduce((sum, row) => sum + Number(row.amount_cents), 0)) : "Indisponível"}
          </div>
          <div className="m-note">somando o conjunto completo</div>
        </div>
        <div className="metric">
          <div className="m-label">Já recebidas</div>
          <div className="m-value">
            {currentFees
              ? formatCents(currentFees.filter((row) => row.status === "paid").reduce((sum, row) => sum + Number(row.amount_cents), 0))
              : "Indisponível"}
          </div>
          <div className="m-note">
            {currentFees ? currentFees.filter((row) => row.status === "paid").length : "—"} mensalidades pagas{store ? " nesta loja" : ""}
          </div>
        </div>
        <div className="metric">
          <div className="m-label">Em atraso</div>
          <div className="m-value">
            {currentFees
              ? formatCents(
                  currentFees
                    .filter((row) => row.status === "open" && row.due_on < today)
                    .reduce((sum, row) => sum + Number(row.amount_cents), 0),
                )
              : "Indisponível"}
          </div>
          <div className="m-note">vencidas e abertas</div>
        </div>
        <div className="metric">
          <div className="m-label">A vencer</div>
          <div className="m-value">
            {currentFees
              ? formatCents(
                  currentFees
                    .filter((row) => row.status === "open" && row.due_on >= today)
                    .reduce((sum, row) => sum + Number(row.amount_cents), 0),
                )
              : "Indisponível"}
          </div>
          <div className="m-note">neste mês</div>
        </div>
      </div>
      <div className="card">
        <div className="toolbar">
          <nav className="tabs" aria-label="Filtrar mensalidades">
            {[
              ["abertas", "A vencer"],
              ["atrasadas", "Atrasadas"],
              ["pagas", "Pagas"],
              ["todas", "Todas"],
            ].map(([key, tabLabel]) => (
              <Link key={key} className={`tab${filter === key ? " active" : ""}`} href={`/operador/mensalidades?filtro=${key}`}>
                {tabLabel}
              </Link>
            ))}
          </nav>
          <span style={{ flex: 1 }} />
          <form action="/operador/mensalidades" method="get" className="search-box">
            <select className="select" name="loja" defaultValue={store} aria-label="Filtrar por loja">
              <option value="">Todas as lojas</option>
              {(stores ?? []).map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <input type="hidden" name="filtro" value={filter} />
            <button className="btn btn-sm" type="submit">
              Filtrar
            </button>
          </form>
        </div>
        {error ? (
          <div className="empty">
            <h3>Mensalidades indisponíveis</h3>
            <p>Não foi possível carregar os registros.</p>
          </div>
        ) : fees?.length ? (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Loja</th>
                  <th className="r">Valor</th>
                  <th>Vencimento</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {fees.map((fee) => {
                  const late = fee.status === "open" && fee.due_on < today;
                  const status = FEE_STATUS[fee.status] ?? { label: fee.status, tone: "b-blue" };
                  const storeName = names.get(fee.store_id) ?? "Loja";
                  return (
                    <tr key={fee.id}>
                      <td>
                        <div className="cell-main">{storeName}</div>
                        <div className="cell-sub">{feeTitle(fee.kind, fee.reference_month ?? `${month}-01`)}</div>
                      </td>
                      <td className="r strong">{formatCents(Number(fee.amount_cents))}</td>
                      <td>{formatDay(fee.due_on)}</td>
                      <td>
                        <span className={`badge ${late ? "b-red" : fee.status === "paid" ? "b-green" : "b-blue"}`}>
                          {late ? "Atrasada" : status.label}
                        </span>
                      </td>
                      <td>
                        <div className="row-actions">
                          {fee.status === "open" && canFinance ? (
                            <form action={createStoreFeeCharge}>
                              <input type="hidden" name="fee_id" value={fee.id} />
                              <PendingSubmit className="btn btn-sm btn-primary">Cobrar loja</PendingSubmit>
                            </form>
                          ) : (
                            <span className="muted">—</span>
                          )}
                          <FeeActions fee={fee} canFinance={canFinance} today={today} storeName={storeName} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="table-foot">
              Mostrando {fees.length} mensalidades · {count ?? "—"} registros encontrados.
            </div>
          </div>
        ) : (
          <div className="empty">
            <h3>Nenhuma mensalidade neste filtro</h3>
            <p>As cobranças são criadas automaticamente na data de vencimento.</p>
          </div>
        )}
      </div>
    </>
  );
}

function FeeActions({ fee, canFinance, today, storeName }: { fee: OperatorFee; canFinance: boolean; today: string; storeName: string }) {
  if (!canFinance) return null;
  return (
    <details className="op-menu">
      <summary className="btn btn-sm">Mais</summary>
      <div className="menu">
        {fee.status === "open" && !fee.boleto_url && (
          <ModalAction label="Registrar boleto" title="Registrar boleto da mensalidade">
            <form action={registerStoreFeeBoleto} className="boleto-form">
              <input type="hidden" name="fee_id" value={fee.id} />
              <label>
                Link HTTPS
                <input name="boleto_url" type="url" pattern="https://.*" required />
              </label>
              <label>
                Linha digitável (opcional)
                <input name="digitable_line" maxLength={120} />
              </label>
              <PendingSubmit className="btn btn-primary">Salvar</PendingSubmit>
            </form>
          </ModalAction>
        )}
        {fee.status === "open" &&
          (fee.boleto_url || fee.charge_id || fee.charge_requested_at ? (
            <p className="form-microcopy">
              Valor e vencimento exigem substituição da cobrança: confira a emissão e o cancelamento no banco com o financeiro antes de
              gerar outra fatura.
            </p>
          ) : (
            <FinancialForm
              action={correctOpenFee}
              hidden={{ id: fee.id, previous_amount: String(fee.amount_cents), previous_due_on: fee.due_on }}
              label="Corrigir valor ou vencimento"
              warning="Corrige esta fatura aberta sem cobrança emitida. Os valores anteriores ficam na auditoria."
              confirmLabel="Conferi os dados e confirmo a correção da fatura"
            >
              <label>
                Valor (R$)
                <input
                  name="amount"
                  inputMode="decimal"
                  defaultValue={(Number(fee.amount_cents) / 100).toFixed(2).replace(".", ",")}
                  required
                />
              </label>
              <label>
                Vencimento
                <input name="due_on" type="date" defaultValue={fee.due_on} required />
              </label>
            </FinancialForm>
          ))}
        {fee.status === "open" && (
          <>
            <ConfirmAction
              action={markStoreFeePaid}
              hidden={{ fee_id: fee.id, paid_on: today }}
              label="Registrar pagamento"
              warning={`Registra a baixa manual de ${formatCents(Number(fee.amount_cents))} para ${storeName}.`}
              confirmLabel="Confirmo o valor e a loja de destino"
            />
            <ConfirmAction
              action={cancelStoreFee}
              hidden={{ fee_id: fee.id }}
              label="Cancelar cobrança"
              warning={`Cancela a cobrança de ${formatCents(Number(fee.amount_cents))} da loja ${storeName}.`}
              confirmLabel="Confirmo o cancelamento"
            >
              <label>
                Motivo
                <input name="reason" required minLength={3} maxLength={300} />
              </label>
            </ConfirmAction>
          </>
        )}
        {fee.status === "paid" && fee.paid_method === "manual" && (
          <ConfirmAction
            action={reopenStoreFee}
            hidden={{ fee_id: fee.id }}
            label="Reabrir"
            warning={`Reabre a baixa manual de ${formatCents(Number(fee.amount_cents))} da loja ${storeName}.`}
            confirmLabel="Confirmo que o pagamento não entrou"
          >
            <label>
              Motivo
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
          </ConfirmAction>
        )}
        <Link href={`/operador/lojas/${fee.store_id}`}>Abrir loja</Link>
      </div>
    </details>
  );
}
