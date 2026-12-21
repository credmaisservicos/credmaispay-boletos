import Link from "next/link";
import { Download, FileCheck2, ReceiptText } from "lucide-react";
import { AdminAlert, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents } from "@/lib/ui/labels";
import { OperatorBatchImport } from "./operator-batch-import";
import "./operator-batch.css";

type Kind = "boletos" | "baixas";
const KINDS: Record<Kind, { title: string; icon: typeof ReceiptText; when: string; columns: string; template: string }> = {
  boletos: { title: "Registrar boletos", icon: ReceiptText, when: "Parcelas sem boleto registrado.", columns: "link_boleto e, se disponível, linha_digitavel", template: "Modelo de parcelas sem boleto" },
  baixas: { title: "Registrar pagamentos", icon: FileCheck2, when: "Pagamentos feitos fora do Asaas.", columns: "data_pagamento (dd/mm/aaaa) e, se necessário, valor_recebido", template: "Modelo de parcelas em aberto" },
};

export default async function OperatorBatchPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, membership } = await requireOperator();
  const canFinance = operatorCan(membership.operator_role, "finance");
  const params = await searchParams;
  const { data: summaryRows, error: summaryError } = await client.rpc("billing_summary", { p_store_id: null });
  const summary = new Map(((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).map((row) => [row.bucket, { count: Number(row.installment_count), cents: Number(row.amount_cents) }]));
  const noBoleto = summary.get("no_boleto"), open = summary.get("open"), overdue = summary.get("overdue");
  const kind: Kind = params.tipo === "baixas" || params.tipo === "boletos" ? params.tipo : (noBoleto?.count ?? 0) > 0 || !summaryRows ? "boletos" : "baixas";
  const task = KINDS[kind];

  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Importar planilha</h1><p className="lede">Traga parcelas de fora do sistema para cobrar junto com as demais. Confira a prévia e os erros antes de importar.</p></div><div className="head-actions"><Link className="btn" href="/operador/cobrancas">Ver cobranças</Link></div></div>
    <div className="metrics"><div className="metric"><span className="m-label">Sem boleto</span><strong className="m-value">{summaryError ? "Indisponível" : noBoleto?.count ?? 0}</strong><span className="m-note">Parcelas que precisam de link</span></div><div className="metric"><span className="m-label">Em aberto</span><strong className="m-value">{summaryError ? "Indisponível" : open?.count ?? 0}</strong><span className="m-note">Parcelas aguardando pagamento</span></div><div className="metric"><span className="m-label">Vencidas</span><strong className="m-value">{summaryError ? "Indisponível" : overdue?.count ?? 0}</strong><span className="m-note">{summaryError ? "" : formatCents(overdue?.cents ?? 0)}</span></div></div>
    {summaryError && <AdminAlert tone="warning">Não foi possível carregar o resumo das parcelas. Você ainda pode preparar uma planilha.</AdminAlert>}

    <AdminPanel title="O que você precisa atualizar" description="Escolha uma operação. O modelo já vem com as parcelas correspondentes." className="card">
      <nav className="tabs" aria-label="Tipo de atualização">
        {(Object.keys(KINDS) as Kind[]).map((key) => { const Icon = KINDS[key].icon; return <Link className={`tab${key === kind ? " active" : ""}`} key={key} href={`/operador/cobrancas/lote?tipo=${key}`} aria-current={key === kind ? "page" : undefined}>
          <Icon size={18} aria-hidden="true" /><span><strong>{KINDS[key].title}</strong><small>{KINDS[key].when}</small></span>
        </Link>; })}
      </nav>
    </AdminPanel>

    <div className="a2-batch-layout">
      <AdminPanel title="1. Baixe e preencha o modelo" description="A planilha contém um identificador por parcela. Complete apenas os campos da operação escolhida." className="card" actions={<a className="btn btn-primary" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}><Download size={15} aria-hidden="true" /> {task.template}</a>}>
        <p className="a2-batch-columns">Colunas necessárias: <strong>{task.columns}</strong>. Você também pode identificar a parcela com <strong>protocolo + parcela</strong>. Arquivos CSV aceitam separador ponto e vírgula ou vírgula.</p>
      </AdminPanel>
      <AdminPanel title="2. Envie, confira e aplique" description="A prévia mostra o resultado de cada linha; uma falha não impede as outras de serem processadas." className="card">
        {canFinance ? <OperatorBatchImport key={kind} kind={kind} /> : <AdminAlert tone="warning">Seu perfil permite baixar o modelo. Para aplicar a planilha, peça a um operador financeiro ou administrador.</AdminAlert>}
      </AdminPanel>
    </div>

    <details className="a2-batch-rules"><summary>Regras e conferências</summary><ul>
      <li>Até 500 linhas e 2 MB por arquivo.</li>
      <li>Informe datas no formato dd/mm/aaaa.</li>
      <li>Confirme os dados antes de aplicar. Baixas em lote respeitam o valor devido da parcela, incluindo multa e juros na data.</li>
      <li>Linhas rejeitadas podem ser baixadas para correção e reenvio.</li>
    </ul></details>
    <nav className="a2-batch-related" aria-label="Outras ferramentas financeiras">
      <Link href="/operador/cobrancas">Abrir cobranças</Link><Link href="/operador/conciliacao">Abrir conciliação</Link>
    </nav>
  </AdminScreen>;
}
