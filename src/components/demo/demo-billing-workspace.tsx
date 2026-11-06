"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Bell, CheckCircle2, ExternalLink, Search, WalletCards } from "lucide-react";
import { DemoShell } from "@/components/demo/demo-shell";
import { demoSeedRequests, demoStorageKey, demoStoreId, type DemoRequest } from "@/lib/demo/model";
import { markDemoInstallmentPaid, registerDemoBoleto } from "@/lib/demo/workflow";
import { PAYMENT_FREQUENCY_LABELS } from "@/lib/billing/payment-terms";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "UTC" });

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
      try {
        const saved = window.localStorage.getItem(demoStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.every((row) => row?.application?.id && Array.isArray(row?.application?.installments))) setRows(parsed as DemoRequest[]);
        }
      } catch {
        window.localStorage.removeItem(demoStorageKey);
      }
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
  const selected = rows.find((row) => row.application.id === selectedId) ?? null;
  const entries = useMemo(() => visibleSales.flatMap((sale) => (sale.application.installments ?? []).map((installment) => ({ sale, installment }))), [visibleSales]);
  const openCount = entries.filter(({ installment }) => installment.status !== "paid").length;
  const paidCount = entries.length - openCount;
  const paidOutCents = entries.filter(({ installment }) => installment.status === "paid").reduce((sum, { sale, installment }) => sum + payoutShare(sale, installment.installmentNumber), 0)
    + visibleSales.reduce((sum, sale) => sum + (sale.application.approvedTerms?.entryCents ?? 0), 0);
  const overdueCount = entries.filter(({ installment }) => installment.status !== "paid" && installment.dueOn < new Date().toISOString().slice(0, 10)).length;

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

  function saveBoleto(event: FormEvent<HTMLFormElement>, id: string, installmentNumber: number) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const url = String(form.get("boleto_url") ?? "").trim();
    const line = String(form.get("digitable_line") ?? "").trim();
    updateApplication(id, (request) => ({ ...request, application: registerDemoBoleto(request.application, installmentNumber, url, line) }), "Boleto registrado na demonstração.");
    event.currentTarget.reset();
  }

  function markPaid(id: string, installmentNumber: number) {
    updateApplication(id, (request) => ({ ...request, application: markDemoInstallmentPaid(request.application, installmentNumber) }), "Pagamento simulado e parcela atualizada.");
  }

  function switchView(next: "operador" | "loja") {
    setView(next);
    const ownSale = sales.find((row) => row.application.storeId === demoStoreId);
    setSelectedId(next === "loja" ? ownSale?.application.id ?? "" : sales[0]?.application.id ?? "");
  }

  return <DemoShell title="Cobranças e parcelas" view={view} active="billing">
    <div className="page-content">
      <div className="page-heading"><div><p className="eyebrow">Painel de cobrança</p><h1>Parcelas e boletos</h1><p>Agenda simulada por venda, com o repasse à loja. A emissão, o Pix e os envios externos não estão conectados nesta prévia.</p></div><div className="view-switch" role="group" aria-label="Trocar perfil da demonstração"><button type="button" aria-pressed={view === "operador"} onClick={() => switchView("operador")}>Operador</button><button type="button" aria-pressed={view === "loja"} onClick={() => switchView("loja")}>Loja</button></div></div>
      <section className="metric-grid" aria-label="Resumo de cobranças"><Metric label="Parcelas em aberto" value={openCount} icon={<WalletCards size={16} />} accent /><Metric label="Vencidas" value={overdueCount} icon={<Bell size={16} />} /><Metric label="Pagas" value={paidCount} icon={<CheckCircle2 size={16} />} /><article className="metric-card"><div className="metric-label"><span>Repasse à loja</span><WalletCards size={16} /></div><strong className="metric-value">{money.format(paidOutCents / 100)}</strong><span className="metric-caption">entrada + principal das parcelas pagas</span></article></section>
      <div className="info-banner">Os boletos e a entrada (Pix) são cobrados em nome da <strong>CredMaisPay</strong>. A loja recebe a entrada e, a cada parcela paga, a parte do principal; a CredMaisPay fica com o acréscimo.</div>
      <section className="panel">
        <div className="panel-header"><div><h2>Calendário de parcelas</h2><p>{view === "operador" ? "Visão consolidada de todas as lojas demonstrativas" : "Somente parcelas da Ótica Central"}</p></div><span className="count-pill">{entries.length}</span></div>
        <div className="toolbar"><label className="search-box"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar cliente, protocolo ou loja" /></label></div>
        {entries.length === 0 ? <div className="empty-state">{sales.length === 0 ? "Conclua uma venda no painel da loja para gerar as parcelas." : "Nenhuma parcela nesta loja."}<div className="mt-4"><Link href="/demo" className="button-secondary">Ir para propostas <ArrowRight size={13} /></Link></div></div> : <div className="overflow-x-auto px-3 pb-3"><table className="installment-table demo-billing-table"><thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Parcela</th><th>Vencimento</th><th>Valor</th><th>Status</th><th>Repasse à loja</th><th>Lembretes</th><th>Carnê</th><th /></tr></thead><tbody>
          {entries.map(({ sale, installment }) => {
            const statusLabel = installment.status === "paid" ? "Paga" : installment.status === "issued" ? "Boleto emitido" : installment.dueOn < new Date().toISOString().slice(0, 10) ? "Vencida" : "Programada";
            const statusKind = installment.status === "paid" ? "status-approved" : installment.status === "issued" ? "status-review" : installment.dueOn < new Date().toISOString().slice(0, 10) ? "status-declined" : "status-pending";
            return <tr key={`${sale.application.id}-${installment.installmentNumber}`}>
              <td><strong>{sale.customerName}</strong><small className="block mt-1 text-muted">{sale.application.id}</small></td><td>{sale.storeName}</td><td>{installment.installmentNumber} / {sale.application.approvedTerms?.installmentCount}<small className="block mt-1 text-muted">{PAYMENT_FREQUENCY_LABELS[sale.application.approvedTerms?.paymentFrequency ?? sale.application.proposedPaymentFrequency ?? "monthly"]}</small></td><td>{date.format(new Date(`${installment.dueOn}T00:00:00Z`))}</td><td className="font-bold">{money.format(installment.amountCents / 100)}</td><td><span className={`status-pill ${statusKind}`}>{statusLabel}</span></td>
              <td className="font-semibold">{money.format(payoutShare(sale, installment.installmentNumber) / 100)}<small className="block mt-1 text-muted">{installment.status === "paid" ? "Repassado" : "Após o pagamento"}</small></td>
              <td><small className="block">E-mail · agendado</small><small className="block mt-1">WhatsApp · agendado</small></td>
              <td><Link className="font-semibold text-brand underline action-control" href={`/demo/carne?id=${encodeURIComponent(sale.application.id)}`}>Abrir carnê</Link></td>
              <td>{installment.status === "paid" ? <span className="text-muted">Baixada</span> : installment.boletoUrl ? <div className="grid gap-1"><a className="font-semibold text-brand underline action-control" href={installment.boletoUrl} target="_blank" rel="noreferrer">Abrir boleto <ExternalLink size={11} className="inline" /></a><button className="button-secondary !min-h-8 !px-2" type="button" onClick={() => markPaid(sale.application.id, installment.installmentNumber)}>Simular pagamento</button></div> : <details className="min-w-[190px]"><summary className="cursor-pointer font-semibold text-brand disclosure-button">Registrar boleto</summary><form className="demo-boleto-form" onSubmit={(event) => saveBoleto(event, sale.application.id, installment.installmentNumber)}><label>Link HTTPS<input type="url" name="boleto_url" pattern="https://.*" placeholder="https://..." required /></label><label>Linha digitável<input name="digitable_line" maxLength={120} /></label><button className="button-primary !min-h-8 !px-2" type="submit">Salvar boleto</button></form></details>}</td>
            </tr>;
          })}
        </tbody></table></div>}
      </section>
      {selected?.application.status === "sale_completed" && <div className="info-banner mt-4">A venda {selected.application.id} tem {selected.application.installments?.length ?? 0} parcelas. O PDF do carnê mostra os dados fictícios desta demonstração.</div>}
    </div>
    {notice && <div role="status" aria-live="polite" className="toast-preview">{notice}</div>}
  </DemoShell>;
}

function Metric({ label, value, icon, accent = false }: { label: string; value: number; icon: ReactNode; accent?: boolean }) {
  return <article className={`metric-card ${accent ? "metric-accent" : ""}`}><div className="metric-label"><span>{label}</span>{icon}</div><strong className="metric-value">{String(value).padStart(2, "0")}<span className="metric-note">parcelas</span></strong></article>;
}
