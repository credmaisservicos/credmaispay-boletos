import Link from "next/link";
import { FinanceHeading, FinanceSummary, FinanceTools } from "@/components/finance-workspace";
import { Download, FileCheck2, FileSpreadsheet, ReceiptText } from "lucide-react";
import { BatchImport } from "@/components/operator/batch-import";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents } from "@/lib/ui/labels";
import "./lote.css";

type Kind = "boletos" | "baixas";
const KINDS: Record<Kind, { title: string; icon: typeof ReceiptText; when: string; columns: string; template: string }> = {
  boletos: { title: "Registrar boletos", icon: ReceiptText, when: "Para parcelas sem boleto (emissão pendente ou com falha).", columns: "link_boleto e, se tiver, linha_digitavel", template: "Modelo com as parcelas sem boleto" },
  baixas: { title: "Dar baixa em pagamentos", icon: FileCheck2, when: "Para parcelas pagas fora do Asaas.", columns: "data_pagamento (dd/mm/aaaa) e, se diferente da parcela, valor_recebido", template: "Modelo com as parcelas em aberto" },
};

/** Batch boletos and write-offs from a spreadsheet (manual fallback: the carnet is issued automatically after contract acceptance). */
export default async function OperatorBatchPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role ?? "admin", "finance");
  const params = await searchParams;
  const { data: summaryRows, error: summaryError } = await client.rpc("billing_summary", { p_store_id: null });
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const noBoleto = summary.get("no_boleto"), open = summary.get("open"), overdue = summary.get("overdue");
  const kind: Kind = params.tipo === "baixas" || params.tipo === "boletos" ? params.tipo : (noBoleto?.count ?? 0) > 0 || !summaryRows ? "boletos" : "baixas";
  const task = KINDS[kind];
  const steps = [
    { title: "Escolha o que fazer", body: <nav className="lt-choice" aria-label="Tipo de planilha">{(Object.keys(KINDS) as Kind[]).map((key) => { const Icon = KINDS[key].icon; return <Link key={key} href={`/operador/cobrancas/lote?tipo=${key}`} aria-current={key === kind ? "page" : undefined}><Icon size={18} aria-hidden="true" /><span><strong>{KINDS[key].title}</strong><small>{KINDS[key].when}</small></span></Link>; })}</nav> },
    { title: "Baixe o modelo já preenchido", body: <><p>O modelo traz as parcelas que precisam deste ajuste, com o id de cada uma.</p><a className="ob-btn" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}><Download size={14} aria-hidden="true" /> {task.template}</a></> },
    { title: "Complete as colunas na planilha", body: <p>Preencha <strong>{task.columns}</strong>. Também vale <strong>protocolo</strong> + <strong>parcela</strong> no lugar de <strong>id_parcela</strong>. Separador ; ou , (o Excel em português salva com ;).</p> },
    { title: "Envie o arquivo e confira a prévia", body: canFinance ? <BatchImport key={kind} kind={kind} /> : <p className="ob-quiet">Só o financeiro ou um administrador aplica planilhas. Você pode baixar o modelo e entregar ao responsável.</p> },
  ];
  return <div className="page-content ob-page lt-page">
    <FinanceHeading title="Cobrança em lote" description="Escolha a operação, confira a prévia da planilha e corrija somente as linhas que falharem." backHref="/operador/financeiro">
      <Link className="ob-btn" href="/operador/cobrancas">Voltar às cobranças</Link>
    </FinanceHeading>
    <FinanceSummary label="Situação das parcelas de todas as lojas" metrics={[
      { label: "Sem boleto", value: summaryError ? "Indisponível" : noBoleto?.count ?? 0, href: "/operador/cobrancas?filtro=sem-boleto" },
      { label: "Em aberto", value: summaryError ? "Indisponível" : open?.count ?? 0, href: "/operador/cobrancas?filtro=abertas" },
      { label: "Vencidas", value: summaryError ? "Indisponível" : overdue?.count ?? 0, detail: summaryError ? undefined : formatCents(overdue?.cents ?? 0), href: "/operador/vencidas" },
    ]} />
    <div className="task-workspace">
      <div className="task-split">
        <ol className="lt-steps">{steps.map((step, index) => <li key={step.title} className="ob-card">
          <div className="lt-step-head"><b aria-hidden="true">{index + 1}</b><h2>{step.title}</h2></div>
          <div className="lt-step-body">{step.body}</div>
        </li>)}</ol>
        <aside className="lt-side" aria-label="Resumo">
          <details className="ob-card">
            <summary className="disclosure-button"><FileSpreadsheet size={15} className="mr-1 inline" aria-hidden="true" />Regras do arquivo</summary>
            <ul className="lt-rules"><li>Máximo de 500 linhas por arquivo.</li><li>Datas no formato dd/mm/aaaa.</li><li>Cada linha mostra o resultado depois de aplicada: o que falhar não impede as outras.</li><li>Baixa em lote não pode passar da parcela com multa e juros da data.</li></ul>
          </details>
        </aside>
      </div>
    </div>
    <FinanceTools title="Consultar antes de aplicar" items={[
      { label: "Cobranças", description: "Abra a parcela, o boleto e o registro de pagamento.", href: "/operador/cobrancas" },
      { label: "Conciliação", description: "Investigue valores ou cobranças com resultado incerto.", href: "/operador/conciliacao" },
    ]} />
  </div>;
}
