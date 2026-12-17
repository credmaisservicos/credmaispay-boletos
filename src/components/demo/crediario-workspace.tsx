"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowRight, Bell, Check, CheckCircle2, ChevronRight, Clock3, FileText,
  Search, ShieldCheck, Store, WalletCards, X,
} from "lucide-react";
import { approveDemoApplication, completeDemoSale, provideDemoInformation, rejectDemoApplication } from "@/lib/demo/workflow";
import { addPaymentDays, calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { DemoShell } from "@/components/demo/demo-shell";
import { demoSeedRequests, demoStorageKey, demoStoreId, type DemoRequest } from "@/lib/demo/model";
import { makeDemoRows, readDemoRows } from "@/components/demo/demo-storage";

const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const exactMoney = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const dateLabel = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "UTC" });
const statusLabels = {
  submitted: "Aguardando análise",
  in_review: "Em análise",
  needs_information: "Aguardando informação",
  approved: "Aprovado",
  rejected: "Recusado",
  sale_completed: "Venda concluída",
} as const;
const filters = ["Todas", "Aguardando análise", "Em análise", "Aguardando informação", "Aprovado", "Recusado", "Venda concluída"];
const now = new Date();
const today = now.toISOString().slice(0, 10);
const exampleDueOn = addPaymentDays(now, 14);
const exampleValidUntil = addPaymentDays(now, 7);

function statusClass(status: string) {
  if (status === "Aguardando análise") return "status-pill status-pending";
  if (status === "Em análise") return "status-pill status-review";
  if (status === "Aguardando informação") return "status-pill status-info";
  if (status === "Aprovado" || status === "Venda concluída") return "status-pill status-approved";
  return "status-pill status-declined";
}

function requestStatus(request: DemoRequest) {
  return statusLabels[request.application.status];
}

function installmentsLabel(request: DemoRequest) {
  const terms = request.application.approvedTerms;
  const count = terms?.installmentCount ?? request.application.proposedInstallmentCount;
  const frequency = terms?.paymentFrequency ?? request.application.proposedPaymentFrequency ?? "monthly";
  const amount = terms?.installmentCents ?? calculateInstallmentTerms({
    saleAmountCents: request.application.proposedSaleAmountCents,
    entryCents: request.application.proposedEntryCents,
    count,
    rateBps: DEFAULT_PAYMENT_RATES_BPS[frequency],
  }).installmentCents;
  return `${count} × ${exactMoney.format(amount / 100)} · ${PAYMENT_FREQUENCY_LABELS[frequency]}`;
}

function minutesLabel(minutes: number) {
  if (minutes === 0) return "agora";
  return `${minutes} min`;
}

export function CrediarioWorkspace() {
  const [rows, setRows] = useState(demoSeedRequests);
  const [ready, setReady] = useState(false);
  const [activeFilter, setActiveFilter] = useState("Todas");
  const [selectedId, setSelectedId] = useState(demoSeedRequests[0].application.id);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"operador" | "loja">("operador");
  const [notice, setNotice] = useState("");
  const [approvedSale, setApprovedSale] = useState("");
  const [approvedEntry, setApprovedEntry] = useState("");
  const [approvedCount, setApprovedCount] = useState("5");
  const [addonPercent, setAddonPercent] = useState((DEFAULT_PAYMENT_RATES_BPS.monthly / 100).toFixed(2));
  const [validUntil, setValidUntil] = useState(exampleValidUntil);
  const [decisionReason, setDecisionReason] = useState("");
  const [firstDueOn, setFirstDueOn] = useState(exampleDueOn);
  const [newSaleAmount, setNewSaleAmount] = useState("");
  const [newEntryAmount, setNewEntryAmount] = useState("0");
  const [newInstallmentCount, setNewInstallmentCount] = useState("5");
  const [newPaymentFrequency, setNewPaymentFrequency] = useState<PaymentFrequency>("monthly");
  const selected = rows.find((row) => row.application.id === selectedId) ?? null;
  const visibleRows = useMemo(() => rows.filter((request) => {
    if (view === "loja" && request.application.storeId !== demoStoreId) return false;
    const status = requestStatus(request);
    const matchesStatus = activeFilter === "Todas" || status === activeFilter;
    const term = search.trim().toLocaleLowerCase("pt-BR");
    const matchesSearch = !term || `${request.customerName} ${request.application.id} ${request.storeName}`.toLocaleLowerCase("pt-BR").includes(term);
    return matchesStatus && matchesSearch;
  }), [activeFilter, rows, search, view]);
  const workspaceRows = view === "loja" ? rows.filter((row) => row.application.storeId === demoStoreId) : rows;
  const pendingCount = workspaceRows.filter((row) => row.application.status === "submitted").length;
  const reviewingCount = workspaceRows.filter((row) => row.application.status === "in_review").length;
  const approvedCountMetric = workspaceRows.filter((row) => row.application.status === "approved").length;
  const completedCount = workspaceRows.filter((row) => row.application.status === "sale_completed").length;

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

  useEffect(() => {
    if (view === "loja" && selected?.application.storeId !== demoStoreId) {
      const nextId = rows.find((row) => row.application.storeId === demoStoreId)?.application.id ?? "";
      const timer = window.setTimeout(() => setSelectedId(nextId), 0);
      return () => window.clearTimeout(timer);
    }
  }, [rows, selected?.application.storeId, view]);

  useEffect(() => {
    if (!selected) return;
    const terms = selected.application.approvedTerms;
    const timer = window.setTimeout(() => {
      setApprovedSale(((terms?.saleAmountCents ?? selected.application.proposedSaleAmountCents) / 100).toFixed(2));
      setApprovedEntry(((terms?.entryCents ?? selected.application.proposedEntryCents) / 100).toFixed(2));
      setApprovedCount(String(terms?.installmentCount ?? selected.application.proposedInstallmentCount));
      const frequency = selected.application.proposedPaymentFrequency ?? "monthly";
      setAddonPercent(((terms?.addonRateBps ?? DEFAULT_PAYMENT_RATES_BPS[frequency]) / 100).toFixed(2));
      setValidUntil(terms?.validUntil ?? exampleValidUntil);
      setFirstDueOn(selected.firstDueOn);
      setDecisionReason("");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedId, selected]);

  function showNotice(message: string) {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 4200);
  }

  function changeView(next: "operador" | "loja") {
    setView(next);
    const nextRequest = next === "loja" ? rows.find((row) => row.application.storeId === demoStoreId) : rows[0];
    if (nextRequest) setSelectedId(nextRequest.application.id);
    setActiveFilter("Todas");
    setSearch("");
  }

  function selectRequest(id: string) {
    setSelectedId(id);
    if (!window.matchMedia("(max-width: 850px)").matches) return;
    const panel = document.getElementById("demo-selected-details");
    if (!panel) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.requestAnimationFrame(() => {
      panel.querySelector<HTMLElement>(".demo-detail-heading")?.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
    });
  }

  function openExample(next: "operador" | "loja") {
    changeView(next);
    window.requestAnimationFrame(() => {
      const target = document.getElementById(next === "loja" ? "demo-new-request" : "solicitacoes");
      if (target instanceof HTMLDetailsElement) target.open = true;
      target?.querySelector<HTMLElement>("summary, button")?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
  }

  function updateRequest(id: string, update: (request: DemoRequest) => DemoRequest, message: string) {
    try {
      const current = rows.find((request) => request.application.id === id);
      if (!current) throw new Error("Solicitação não encontrada nesta demonstração.");
      const updated = update(current);
      setRows((currentRows) => currentRows.map((request) => request.application.id === id ? updated : request));
      showNotice(message);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "Não foi possível concluir esta ação.");
    }
  }

  function approveSelected() {
    if (!selected) return;
    const saleAmountCents = Math.round(Number(approvedSale.replace(",", ".")) * 100);
    const entryCents = Math.round(Number(approvedEntry.replace(",", ".")) * 100);
    const addonRateBps = Math.round(Number(addonPercent.replace(",", ".")) * 100);
    const count = Number(approvedCount);
    updateRequest(selected.application.id, (request) => ({
      ...request,
      application: approveDemoApplication(request.application, {
        saleAmountCents, entryCents, installmentCount: count, addonRateBps, validUntil,
      }, today),
    }), "Proposta aprovada. A loja já pode conferir as condições.");
  }

  function decideNeedsInformation() {
    if (!selected) return;
    updateRequest(selected.application.id, (request) => ({
      ...request,
      application: rejectDemoApplication(request.application, "needs_information", decisionReason || "Enviar o comprovante de renda atualizado."),
    }), "Pedido de informação enviado à loja.");
  }

  function declineSelected() {
    if (!selected) return;
    updateRequest(selected.application.id, (request) => ({
      ...request,
      application: rejectDemoApplication(request.application, "rejected", decisionReason || "A proposta não atende à política de crédito."),
    }), "Proposta recusada. A loja recebeu o motivo.");
  }

  function submitProposal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const customerName = String(form.get("customer_name") ?? "").trim();
    const customerCpf = String(form.get("customer_cpf") ?? "").replace(/\D/g, "");
    const customerPhone = String(form.get("customer_phone") ?? "").trim();
    const customerEmail = String(form.get("customer_email") ?? "").trim();
    const saleDescription = String(form.get("sale_description") ?? "").trim();
    const saleAmountCents = Math.round(Number(form.get("sale_amount")) * 100);
    const entryCents = Math.round(Number(form.get("entry")) * 100);
    const installmentCount = Number(form.get("installment_count"));
    const paymentFrequency = String(form.get("payment_frequency"));
    const dueDate = String(form.get("first_due_on") ?? "");
    if (customerCpf.length !== 11 || !Number.isInteger(saleAmountCents) || saleAmountCents <= entryCents || entryCents < 0
      || !Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 48
      || !PAYMENT_FREQUENCIES.includes(paymentFrequency as PaymentFrequency) || dueDate < today) {
      showNotice("Confira CPF, entrada, valor, quantidade de parcelas e primeiro vencimento.");
      return;
    }
    let serial = 2842;
    while (rows.some((row) => row.application.id === `CP-${serial}`)) serial += 1;
    const id = `CP-${serial}`;
    const request: DemoRequest = {
      application: { id, storeId: demoStoreId, status: "submitted", proposedSaleAmountCents: saleAmountCents, proposedEntryCents: entryCents, proposedInstallmentCount: installmentCount, proposedPaymentFrequency: paymentFrequency as PaymentFrequency },
      customerName, customerCpf, customerPhone, customerEmail,
      initials: customerName.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join(""),
      storeName: "Ótica Central", saleDescription, firstDueOn: dueDate, submittedMinutesAgo: 0,
      documents: ["RG ou CNH", "Comprovante de endereço", "3 extratos bancários", "Comprovante de renda"],
    };
    setRows((current) => [request, ...current]);
    setSelectedId(id);
    setActiveFilter("Todas");
    event.currentTarget.reset();
    setNewSaleAmount("");
    setNewEntryAmount("0");
    setNewInstallmentCount("5");
    setNewPaymentFrequency("monthly");
    showNotice(`Solicitação ${id} enviada para a fila do operador.`);
  }

  function finishSale() {
    if (!selected) return;
    updateRequest(selected.application.id, (request) => ({
      ...request,
      firstDueOn,
      application: completeDemoSale(request.application, firstDueOn, today),
    }), "Venda concluída. As parcelas e lembretes foram gerados na demonstração.");
  }

  function resubmitInformation() {
    if (!selected) return;
    updateRequest(selected.application.id, (request) => ({
      ...request,
      submittedMinutesAgo: 0,
      application: provideDemoInformation(request.application),
    }), "Informacoes complementares enviadas. A solicitacao voltou para a fila do operador.");
  }

  function resetDemo() {
    if (!window.confirm("Reiniciar o cenário? Isso apaga as alterações de demonstração neste navegador.")) return;
    setRows(makeDemoRows());
    setSelectedId(demoSeedRequests[0].application.id);
    setActiveFilter("Todas");
    setSearch("");
    setView("operador");
    showNotice("Demonstração restaurada para os dados iniciais.");
  }

  const countPreview = Math.max(1, Number(approvedCount) || 1);
  const approvedFrequency = selected?.application.proposedPaymentFrequency ?? "monthly";
  let totalPreviewCents = 0;
  let approvedInstallmentPreviewCents = 0;
  try {
    const terms = calculateInstallmentTerms({
      saleAmountCents: Math.round(Number(approvedSale.replace(",", ".")) * 100),
      entryCents: Math.round(Number(approvedEntry.replace(",", ".")) * 100),
      count: countPreview,
      rateBps: Math.round(Number(addonPercent.replace(",", ".")) * 100),
    });
    totalPreviewCents = terms.totalCents;
    approvedInstallmentPreviewCents = terms.installmentCents;
  } catch { /* Keeps the preview blank while the operator edits incomplete values. */ }
  let proposedPreviewCents = 0;
  try {
    proposedPreviewCents = calculateInstallmentTerms({
      saleAmountCents: Math.round(Number(newSaleAmount) * 100),
      entryCents: Math.round(Number(newEntryAmount || "0") * 100),
      count: Number(newInstallmentCount),
      rateBps: DEFAULT_PAYMENT_RATES_BPS[newPaymentFrequency],
    }).installmentCents;
  } catch { /* The preview appears when the proposal fields are valid. */ }

  return <DemoShell title={view === "operador" ? "An\u00e1lise de cr\u00e9dito" : "\u00c1rea da loja \u00b7 \u00d3tica Central"} view={view} active="home" onReset={resetDemo} description="Prévia interativa do CredCompras com dados fictícios guardados apenas neste navegador.">
    <div className="page-content">
          <section className="panel mb-4 p-4" aria-labelledby="demo-examples">
            <h1 id="demo-examples" className="text-xl font-bold">Escolha uma tarefa de exemplo</h1>
            <p className="my-2 text-sm text-muted">Use apenas nomes, documentos e contatos fictícios. As alterações ficam neste navegador.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="button-secondary" disabled={!ready} onClick={() => openExample("operador")}>Analisar uma proposta</button>
              <button type="button" className="button-secondary" disabled={!ready} onClick={() => openExample("loja")}>Simular uma proposta na loja</button>
              <Link className="button-secondary" href="/demo/carne">Ver um carnê de exemplo</Link>
            </div>
          </section>
          <div className="page-heading">
            <div><h2 className="text-xl font-bold">{view === "operador" ? "Fila de análise" : "Solicitações da loja"}</h2><p>{view === "operador" ? "Revise uma proposta de exemplo." : "Acompanhe uma proposta de crediário simulada."}</p></div>
            <div className="page-heading-actions">
              {view === "loja" && <a className="button-primary demo-mobile-action" href="#demo-new-request">Nova proposta</a>}
              <div className="view-switch" role="group" aria-label="Trocar perfil da demonstração">
                <button type="button" aria-pressed={view === "operador"} onClick={() => changeView("operador")}>Operador</button>
                <button type="button" aria-pressed={view === "loja"} onClick={() => changeView("loja")}>Loja</button>
              </div>
            </div>
          </div>

          <section className="metric-grid" aria-label="Resumo da operação">
            <Metric label="Aguardando análise" value={pendingCount} note="propostas" icon={<Clock3 size={16} />} accent />
            <Metric label="Em análise" value={reviewingCount} note="operador" icon={<Search size={16} />} />
            <Metric label="Aprovadas" value={approvedCountMetric} note="aguardando loja" icon={<CheckCircle2 size={16} />} />
            <Metric label="Vendas concluídas" value={completedCount} note="nesta prévia" icon={<WalletCards size={16} />} />
          </section>

          <div className="content-grid">
            <section id="solicitacoes" className="panel" aria-labelledby="queue-title">
              <div className="panel-header"><div><h2 id="queue-title">{view === "operador" ? "Solicitações recebidas" : "Seus clientes"}</h2><p>{view === "operador" ? "Fila atualizada neste navegador" : "Apenas registros da Ótica Central"}</p></div><span className="count-pill">{visibleRows.length}</span></div>
              <div className="toolbar">
                <label className="search-box"><Search size={15} aria-hidden="true" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar cliente, protocolo ou loja" aria-label="Buscar solicitações" /></label>
              </div>
              <div className="toolbar demo-filter-list" role="group" aria-label="Filtrar solicitações">
                {filters.map((filter) => <button key={filter} type="button" className="filter-chip" aria-pressed={activeFilter === filter} onClick={() => setActiveFilter(filter)}>{filter}</button>)}
              </div>
              <div className="request-list">
                {visibleRows.length === 0 ? <p className="empty-state">Nenhuma solicitação encontrada.</p> : visibleRows.map((request) => {
                  const status = requestStatus(request);
                  return <button key={request.application.id} type="button" className="request-row" aria-controls="demo-selected-details" aria-label={`Abrir detalhes de ${request.customerName}: ${status}`} aria-current={selected?.application.id === request.application.id} onClick={() => selectRequest(request.application.id)}>
                    <span className="customer-cell"><span className="avatar">{request.initials}</span><span className="min-w-0"><span className="customer-name">{request.customerName}</span><span className="customer-subtitle">{request.application.id} · {request.storeName}</span></span></span>
                    <span className="row-value">{money.format(request.application.proposedSaleAmountCents / 100)}</span>
                    <span className="row-store">{installmentsLabel(request)}</span>
                    <span className={`wait-time ${request.submittedMinutesAgo >= 12 ? "urgent" : ""}`}><Clock3 size={12} /> {minutesLabel(request.submittedMinutesAgo)}</span>
                    <span className="request-status"><span className={statusClass(status)}>{status}</span><ChevronRight size={15} /></span>
                  </button>;
                })}
              </div>
            </section>

            {view === "operador" && selected ? <OperatorDetail
              request={selected}
              approvedSale={approvedSale} setApprovedSale={setApprovedSale}
              approvedEntry={approvedEntry} setApprovedEntry={setApprovedEntry}
              approvedCount={approvedCount} setApprovedCount={setApprovedCount}
              addonPercent={addonPercent} setAddonPercent={setAddonPercent}
              validUntil={validUntil} setValidUntil={setValidUntil}
              decisionReason={decisionReason} setDecisionReason={setDecisionReason}
              totalPreviewCents={totalPreviewCents} installmentPreviewCents={approvedInstallmentPreviewCents} countPreview={countPreview} paymentFrequency={approvedFrequency}
              onApprove={approveSelected} onRequestInfo={decideNeedsInformation} onReject={declineSelected}
            /> : <StoreDetail
              request={selected}
              firstDueOn={firstDueOn} setFirstDueOn={setFirstDueOn}
              newSaleAmount={newSaleAmount} setNewSaleAmount={setNewSaleAmount}
              newEntryAmount={newEntryAmount} setNewEntryAmount={setNewEntryAmount}
              newInstallmentCount={newInstallmentCount} setNewInstallmentCount={setNewInstallmentCount}
              newPaymentFrequency={newPaymentFrequency} setNewPaymentFrequency={setNewPaymentFrequency}
              proposedPreviewCents={proposedPreviewCents}
              onComplete={finishSale} onSubmit={submitProposal} onResubmit={resubmitInformation}
            />}
          </div>
    </div>
    {notice && <div role="status" aria-live="polite" className="toast-preview">{notice}</div>}
  </DemoShell>;
}

function OperatorDetail({
  request, approvedSale, setApprovedSale, approvedEntry, setApprovedEntry, approvedCount, setApprovedCount,
  addonPercent, setAddonPercent, validUntil, setValidUntil, decisionReason, setDecisionReason,
  totalPreviewCents, installmentPreviewCents, countPreview, paymentFrequency, onApprove, onRequestInfo, onReject,
}: {
  request: DemoRequest;
  approvedSale: string; setApprovedSale: (value: string) => void;
  approvedEntry: string; setApprovedEntry: (value: string) => void;
  approvedCount: string; setApprovedCount: (value: string) => void;
  addonPercent: string; setAddonPercent: (value: string) => void;
  validUntil: string; setValidUntil: (value: string) => void;
  decisionReason: string; setDecisionReason: (value: string) => void;
  totalPreviewCents: number; installmentPreviewCents: number; countPreview: number; paymentFrequency: PaymentFrequency;
  onApprove: () => void; onRequestInfo: () => void; onReject: () => void;
}) {
  const application = request.application;
  const canDecide = application.status === "submitted" || application.status === "in_review";
  return <aside id="demo-selected-details" tabIndex={-1} className="panel detail-panel" aria-label="Detalhes da proposta">
    <div className="detail-header"><div className="detail-header-top"><span className="detail-kicker">Protocolo {application.id}</span><span className={statusClass(requestStatus(request))}>{requestStatus(request)}</span></div><h2 className="demo-detail-heading" tabIndex={-1}>{request.customerName}</h2><p>{request.storeName} · {request.customerPhone}</p></div>
    <div className="detail-body">
      <section className="detail-section"><h3 className="detail-section-title">Documentos <small>{request.documents.length} itens</small></h3><div className="document-list">{request.documents.map((name) => <div key={name} className="document-row"><span className="document-name"><FileText size={14} /> {name}</span><span className="document-meta"><Check className="document-check inline" size={12} /> Recebido</span></div>)}</div></section>
      <section className="detail-section"><h3 className="detail-section-title">Proposta da loja <small>enviada {minutesLabel(request.submittedMinutesAgo)}</small></h3><div className="proposal-box"><div><small>Produto</small><strong>{request.saleDescription}</strong><small className="mt-2 block">Valor da venda</small><strong>{money.format(application.proposedSaleAmountCents / 100)}</strong></div><div className="proposal-terms">Entrada {money.format(application.proposedEntryCents / 100)}<br />{application.proposedInstallmentCount} parcelas · {PAYMENT_FREQUENCY_LABELS[application.proposedPaymentFrequency ?? "monthly"]}<br />1º venc. {dateLabel.format(new Date(`${request.firstDueOn}T00:00:00Z`))}</div></div></section>
      {application.status === "approved" && application.approvedTerms && <section className="detail-section"><h3 className="detail-section-title">Condições devolvidas</h3><div className="approved-preview"><strong>{application.approvedTerms.installmentCount} × {exactMoney.format(application.approvedTerms.installmentCents / 100)}</strong><span>Total: {exactMoney.format(application.approvedTerms.totalInstallmentsCents / 100)}</span><small>Taxa {application.approvedTerms.addonRateBps / 100}% · Válida até {dateLabel.format(new Date(`${application.approvedTerms.validUntil}T00:00:00Z`))}</small></div></section>}
      {(application.status === "rejected" || application.status === "needs_information") && <p className="decision-reason">{application.decisionReason}</p>}
      {canDecide && <>
        <section className="detail-section"><h3 className="detail-section-title">Condições aprovadas</h3>
          <div className="demo-form-grid">
            <Field label="Valor aprovado (R$)" value={approvedSale} onChange={setApprovedSale} type="number" min="0.01" step="0.01" />
            <Field label="Entrada (R$)" value={approvedEntry} onChange={setApprovedEntry} type="number" min="0" step="0.01" />
            <Field label="Parcelas" value={approvedCount} onChange={setApprovedCount} type="number" min="1" max="48" step="1" />
            <Field label="Acréscimo por parcela (%)" value={addonPercent} onChange={setAddonPercent} type="number" min="0" max="100" step="0.01" />
            <Field label="Válida até" value={validUntil} onChange={setValidUntil} type="date" />
          </div>
          <div className="approved-preview"><span>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · {countPreview} parcelas</span><strong>{exactMoney.format(installmentPreviewCents / 100)} cada</strong><small>Taxa sobre o valor integral da venda em cada parcela. Total: {exactMoney.format(totalPreviewCents / 100)}.</small></div>
        </section>
        <label className="form-field demo-reason-field"><span>Motivo para pendência ou recusa</span><textarea value={decisionReason} onChange={(event) => setDecisionReason(event.target.value)} maxLength={500} placeholder="Explique o que falta ou o motivo da decisão" /></label>
        <div className="decision-actions"><button type="button" onClick={onApprove}><CheckCircle2 size={14} /> Aprovar</button><button type="button" onClick={onRequestInfo}><Bell size={13} /> Pedir informação</button><button type="button" onClick={onReject}><X size={13} /> Recusar</button></div>
      </>}
    </div>
    <p className="panel-footer"><ShieldCheck size={13} className="mr-1 inline" /> Demonstração local. A análise de crédito real continua com o operador.</p>
  </aside>;
}

function StoreDetail({ request, firstDueOn, setFirstDueOn, newSaleAmount, setNewSaleAmount, newEntryAmount, setNewEntryAmount, newInstallmentCount, setNewInstallmentCount, newPaymentFrequency, setNewPaymentFrequency, proposedPreviewCents, onComplete, onSubmit, onResubmit }: {
  request: DemoRequest | null;
  firstDueOn: string; setFirstDueOn: (value: string) => void;
  newSaleAmount: string; setNewSaleAmount: (value: string) => void;
  newEntryAmount: string; setNewEntryAmount: (value: string) => void;
  newInstallmentCount: string; setNewInstallmentCount: (value: string) => void;
  newPaymentFrequency: PaymentFrequency; setNewPaymentFrequency: (value: PaymentFrequency) => void;
  proposedPreviewCents: number;
  onComplete: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onResubmit: () => void;
}) {
  const status = request ? request.application.status : null;
  const approved = request?.application.approvedTerms;
  return <aside id="demo-selected-details" tabIndex={-1} className="panel detail-panel" aria-label="Ações da loja">
    <div className="detail-header"><span className="detail-kicker">Atendimento na loja</span><h2 className="demo-detail-heading" tabIndex={-1}>{status === "approved" ? "Proposta aprovada" : status === "sale_completed" ? "Venda concluída" : "Nova solicitação"}</h2><p>{status === "approved" ? "Confira as condições e conclua a venda." : status === "sale_completed" ? "As parcelas foram criadas para esta venda." : "Preencha os dados essenciais e envie para análise."}</p></div>
    <div className="detail-body">
      {request && <section className="detail-section"><h3 className="detail-section-title">Último protocolo <small>{request.application.id}</small></h3><div className="store-status-card"><span className={statusClass(requestStatus(request))}>{requestStatus(request)}</span><strong>{request.customerName}</strong><span>{request.storeName} · {money.format(request.application.proposedSaleAmountCents / 100)}</span>{request.application.decisionReason && <small>{request.application.decisionReason}</small>}</div></section>}
      {status === "needs_information" && <section className="detail-section"><p className="decision-reason">O operador solicitou informacoes: {request?.application.decisionReason}</p><button type="button" className="button-primary w-full" onClick={onResubmit}>Confirmar complemento e reenviar</button></section>}
      {approved && status === "approved" && <section className="detail-section"><h3 className="detail-section-title">Condições do operador</h3><div className="approved-preview"><span>{PAYMENT_FREQUENCY_LABELS[approved.paymentFrequency]} · {approved.installmentCount} parcelas</span><strong>{exactMoney.format(approved.installmentCents / 100)} cada</strong><small>Total das parcelas: {exactMoney.format(approved.totalInstallmentsCents / 100)} · entrada {exactMoney.format(approved.entryCents / 100)} · taxa de {approved.addonRateBps / 100}% por parcela · validade {dateLabel.format(new Date(`${approved.validUntil}T00:00:00Z`))}</small></div><div className="form-field"><label htmlFor="demo-first-due">Primeiro vencimento</label><input id="demo-first-due" type="date" min={today} value={firstDueOn} onChange={(event) => setFirstDueOn(event.target.value)} /></div><button type="button" className="button-primary w-full" onClick={onComplete}>Concluir venda e gerar parcelas <ArrowRight size={14} /></button></section>}
      {status === "sale_completed" && <section className="detail-section"><p className="sale-complete-note"><CheckCircle2 size={16} /> Venda salva na demonstração. Os lembretes ficam agendados para os vencimentos.</p><Link className="button-primary w-full" href={`/demo/cobrancas?id=${encodeURIComponent(request?.application.id ?? "")}&view=store`}>Ver parcelas e carnê <ArrowRight size={14} /></Link></section>}
      <details id="demo-new-request" className="demo-new-request" open={status !== "approved" && status !== "sale_completed"}>
        <summary className="disclosure-button">Nova proposta</summary>
        <form className="demo-form" onSubmit={onSubmit}>
          <div className="demo-form-grid">
            <Field label="Nome completo" name="customer_name" required maxLength={120} />
            <Field label="CPF" name="customer_cpf" required inputMode="numeric" maxLength={14} placeholder="000.000.000-00" />
            <Field label="Celular" name="customer_phone" required type="tel" placeholder="(00) 00000-0000" />
            <Field label="E-mail" name="customer_email" required type="email" placeholder="cliente@email.com" />
            <Field label="Produto ou serviço" name="sale_description" required maxLength={120} />
            <Field label="Valor da venda (R$)" name="sale_amount" value={newSaleAmount} onChange={setNewSaleAmount} required type="number" min="0.01" step="0.01" />
            <Field label="Entrada (R$)" name="entry" value={newEntryAmount} onChange={setNewEntryAmount} required type="number" min="0" step="0.01" />
            <Field label="Quantidade de parcelas" name="installment_count" value={newInstallmentCount} onChange={setNewInstallmentCount} required type="number" min="1" max="48" step="1" />
            <label className="form-field"><span>Frequência de pagamento</span><select name="payment_frequency" value={newPaymentFrequency} onChange={(event) => setNewPaymentFrequency(event.target.value as PaymentFrequency)} required>{PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]} · {(DEFAULT_PAYMENT_RATES_BPS[frequency] / 100).toFixed(2)}%</option>)}</select></label>
            <Field label="Primeiro vencimento" name="first_due_on" required type="date" min={today} defaultValue={exampleDueOn} />
          </div>
          <div className="approved-preview"><span>Prévia da proposta · taxa sobre o valor integral por parcela</span><strong>{proposedPreviewCents ? exactMoney.format(proposedPreviewCents / 100) : "Informe o valor"} cada</strong><small>{PAYMENT_FREQUENCY_LABELS[newPaymentFrequency]} · entrada reduz o saldo parcelado, mas não reduz a base da taxa.</small></div>
          <p className="demo-form-note">Use dados fictícios. Este modo local não envia nem armazena documentos pessoais.</p>
          <button className="button-primary w-full" type="submit">Enviar para aprovação <ArrowRight size={14} /></button>
        </form>
      </details>
    </div>
    <p className="panel-footer"><Store size={13} className="mr-1 inline" /> A loja consulta somente os próprios clientes e propostas.</p>
  </aside>;
}

function Field({ label, value, onChange, name, ...props }: {
  label: string; value?: string; onChange?: (value: string) => void; name?: string;
  type?: string; min?: string; max?: string; maxLength?: number; step?: string; required?: boolean;
  inputMode?: "text" | "numeric" | "email" | "tel" | "decimal"; placeholder?: string; defaultValue?: string;
}) {
  return <label className="form-field"><span>{label}</span><input {...props} name={name} value={value} onChange={onChange ? (event) => onChange(event.target.value) : undefined} /></label>;
}

function Metric({ label, value, note, icon, accent = false }: { label: string; value: number; note: string; icon: ReactNode; accent?: boolean }) {
  return <article className={`metric-card ${accent ? "metric-accent" : ""}`}><div className="metric-label"><span>{label}</span>{icon}</div><strong className="metric-value">{String(value).padStart(2, "0")}<span className="metric-note">{note}</span></strong></article>;
}
