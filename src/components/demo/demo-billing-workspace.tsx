"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Bell, CheckCircle2, Search, WalletCards } from "lucide-react";
import { DemoShell } from "@/components/demo/demo-shell";
import { readDemoRows } from "@/components/demo/demo-storage";
import { demoSeedRequests, demoStorageKey, demoStoreId, type DemoRequest } from "@/lib/demo/model";
import { markDemoInstallmentPaid, registerDemoBoleto } from "@/lib/demo/workflow";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "UTC" });
const exampleBoletoUrl = "https://example.invalid/boleto";

/** Store payout for one installment: its share of the principal (sale − entry), same rule as the real system. */
function payoutShare(request: DemoRequest, installmentNumber: number) {
  const terms = request.application.approvedTerms;
  const installments = request.application.installments ?? [];
  if (!terms) return 0;
  const principal = terms.saleAmountCents - terms.entryCents;
  const total = installments.reduce((sum, item) => sum + item.amountCents, 0);
  const before = installments.filter((item) => item.installmentNumber < installmentNumber).reduce((sum, item) => sum + item.amountCents, 0);
  const upto = before + (installments.find((item) => item.installmentNumber === installmentNumber)?.amountCents ?? 0);
  return total ? Math.floor(principal * upto / total) - Math.floor(principal * before / total) : 0;
}

export function DemoBillingWorkspace({ requestId, initialView }: { requestId: string; initialView: "operador" | "loja" }) {
  const [rows, setRows] = useState(demoSeedRequests);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState(initialView);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState(requestId);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setRows(readDemoRows(window.localStorage));
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (ready) window.localStorage.setItem(demoStorageKey, JSON.stringify(rows));
  }, [ready, rows]);

  const sales = rows.filter((row) => row.application.status === "sale_completed" && Array.isArray(row.application.installments));
  const scopedSales = view === "loja" ? sales.filter((row) => row.application.storeId === demoStoreId) : sales;
  const visibleSales = scopedSales.filter((row) => !search || `${row.customerName} ${row.application.id} ${row.storeName}`.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")));
  const selected = visibleSales.find((row) => row.application.id === selectedId) ?? visibleSales[0] ?? null;
  const invalidReference = ready && selectedId !== "" && !scopedSales.some((row) => row.application.id === selectedId);
  const installments = selected?.application.installments ?? [];
  const allInstallments = visibleSales.flatMap((sale) => (sale.application.installments ?? []).map((installment) => ({ sale, installment })));
  const openCount = allInstallments.filter(({ installment }) => installment.status !== "paid").length;
  const paidCount = allInstallments.length - openCount;
  const paidOutCents = allInstallments.filter(({ installment }) => installment.status === "paid").reduce((sum, { sale, installment }) => sum + payoutShare(sale, installment.installmentNumber), 0)
    + visibleSales.reduce((sum, sale) => sum + (sale.application.approvedTerms?.entryCents ?? 0), 0);
  const overdueCount = allInstallments.filter(({ installment }) => installment.status !== "paid" && installment.dueOn < new Date().toISOString().slice(0, 10)).length;

  function updateApplication(id: string, update: (request: DemoRequest) => DemoRequest, message: string) {
    try {
      const current = rows.find((request) => request.application.id === id);
      if (!current) throw new Error("Venda não encontrada nesta demonstração.");
      const updated = update(current);
      setRows((currentRows) => currentRows.map((request) => request.application.id === id ? updated : request));
      setNotice(message);
      window.setTimeout(() => setNotice(""), 4200);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Não foi possível atualizar a parcela.");
    }
  }

  function simulateBoleto(id: string, installmentNumber: number) {
    updateApplication(id, (request) => ({ ...request, application: registerDemoBoleto(request.application, installmentNumber, exampleBoletoUrl, "") }), "Emissão simulada. Agora você pode simular o pagamento da parcela.");
  }

  function markPaid(id: string, installmentNumber: number) {
    updateApplication(id, (request) => ({ ...request, application: markDemoInstallmentPaid(request.application, installmentNumber) }), `Pagamento simulado na parcela ${installmentNumber}.`);
  }

  function switchView(next: "operador" | "loja") {
    setView(next);
    setSelectedId("");
  }

  return <DemoShell title="Cobranças e parcelas" view={view} active="billing">
    <div className="page-content">
      <div className="page-heading">
        <div><h1>Cobranças simuladas</h1><p>Use a compra de exemplo para simular a emissão do boleto e o pagamento das parcelas. As alterações ficam neste navegador.</p></div>
        <div className="view-switch" role="group" aria-label="Perfil da demonstração"><button type="button" aria-pressed={view === "operador"} onClick={() => switchView("operador")}>Operador</button><button type="button" aria-pressed={view === "loja"} onClick={() => switchView("loja")}>Loja</button></div>
      </div>
      <section className="panel mb-4" aria-labelledby="demo-billing-purchase">
        <div className="panel-header"><div><h2 id="demo-billing-purchase">Compra de exemplo</h2><p>{view === "operador" ? "Compras de todas as lojas demonstrativas" : "Compras da Ótica Central"}</p></div></div>
        {!ready ? <p role="status" className="empty-state">Carregando compras de exemplo…</p> : <>
          {invalidReference && <p role="status" className="info-banner mx-3">A referência não está disponível neste cenário. Selecione outra compra ou volte às propostas.</p>}
          {scopedSales.length > 0 && <div className="toolbar">
            <label className="search-box"><Search size={15} aria-hidden /><span className="sr-only">Buscar compra</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar cliente, protocolo ou loja" /></label>
          </div>}
          {selected ? <div className="px-3 pb-3">
            <div className="form-field">
              <label htmlFor="demo-billing-purchase-select">Compra selecionada</label>
              <select id="demo-billing-purchase-select" className="min-h-11 rounded-xl border border-[var(--line)] bg-white px-3" value={selected.application.id} onChange={(event) => setSelectedId(event.target.value)}>
                {visibleSales.map((sale) => <option key={sale.application.id} value={sale.application.id}>{sale.customerName} · {sale.application.id} · {sale.storeName}</option>)}
              </select>
            </div>
            <Link className="button-secondary" href={`/demo/carne?id=${encodeURIComponent(selected.application.id)}&view=${view === "loja" ? "store" : "operator"}`}>Ver carnê de exemplo</Link>
          </div> : <div className="empty-state">
            <p>{scopedSales.length === 0 ? "Conclua uma venda simulada para gerar as parcelas." : "Nenhuma compra corresponde à busca."}</p>
            <div className="mt-4">{search ? <button type="button" className="button-secondary" onClick={() => setSearch("")}>Limpar busca</button> : <Link href="/demo" className="button-secondary">Ir para propostas <ArrowRight size={13} /></Link>}</div>
          </div>}
        </>}
      </section>
      {selected && <section className="panel" aria-labelledby="demo-billing-installments">
        <div className="panel-header"><div><h2 id="demo-billing-installments">Parcelas da compra selecionada</h2></div><span className="count-pill">{installments.length}</span></div>
        <div className="overflow-x-auto px-3 pb-3"><table className="installment-table demo-billing-table"><thead><tr><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Status</th><th>Repasse simulado</th><th>Ação</th></tr></thead><tbody>
          {installments.map((installment) => {
            const statusLabel = installment.status === "paid" ? "Pagamento simulado" : installment.status === "issued" ? "Boleto de exemplo gerado" : installment.dueOn < new Date().toISOString().slice(0, 10) ? "Vencida" : "Programada";
            const statusKind = installment.status === "paid" ? "status-approved" : installment.status === "issued" ? "status-review" : installment.dueOn < new Date().toISOString().slice(0, 10) ? "status-declined" : "status-pending";
            return <tr key={`${selected.application.id}-${installment.installmentNumber}`}>
              <td>{installment.installmentNumber} / {selected.application.approvedTerms?.installmentCount}<small className="block mt-1 text-muted">{PAYMENT_FREQUENCY_LABELS[selected.application.approvedTerms?.paymentFrequency ?? selected.application.proposedPaymentFrequency ?? "monthly"]}</small></td><td>{date.format(new Date(`${installment.dueOn}T00:00:00Z`))}</td><td className="font-bold">{money.format(installment.amountCents / 100)}</td><td><span className={`status-pill ${statusKind}`}>{statusLabel}</span></td>
              <td className="font-semibold">{money.format(payoutShare(selected, installment.installmentNumber) / 100)}<small className="block mt-1 text-muted">{installment.status === "paid" ? "Repasse simulado" : "Após simular o pagamento"}</small></td>
              <td>{installment.status === "paid" ? <span className="text-muted">Concluída no exemplo</span> : installment.boletoUrl
                ? <button className="button-secondary" type="button" onClick={() => markPaid(selected.application.id, installment.installmentNumber)}>Simular pagamento</button>
                : <button className="button-secondary" type="button" onClick={() => simulateBoleto(selected.application.id, installment.installmentNumber)}>Simular emissão</button>}
              </td>
            </tr>;
          })}
        </tbody></table></div>
      </section>}
      {visibleSales.length > 0 && <section className="metric-grid mt-4" aria-label="Resumo das compras de exemplo"><Metric label="Parcelas em aberto" value={openCount} icon={<WalletCards size={16} />} accent /><Metric label="Vencidas" value={overdueCount} icon={<Bell size={16} />} /><Metric label="Pagamentos simulados" value={paidCount} icon={<CheckCircle2 size={16} />} /><article className="metric-card"><div className="metric-label"><span>Repasse simulado</span><WalletCards size={16} /></div><strong className="metric-value">{money.format(paidOutCents / 100)}</strong><span className="metric-caption">Entrada + principal das parcelas pagas no exemplo</span></article></section>}
    </div>
    {notice && <div role="status" aria-live="polite" className="toast-preview">{notice}</div>}
  </DemoShell>;
}

function Metric({ label, value, icon, accent = false }: { label: string; value: number; icon: ReactNode; accent?: boolean }) {
  return <article className={`metric-card ${accent ? "metric-accent" : ""}`}><div className="metric-label"><span>{label}</span>{icon}</div><strong className="metric-value">{String(value).padStart(2, "0")}<span className="metric-note">parcelas</span></strong></article>;
}
