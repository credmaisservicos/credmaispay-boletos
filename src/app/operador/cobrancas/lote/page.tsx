import Link from "next/link";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCents } from "@/lib/ui/labels";
import { Icon } from "@/components/op/icon";
import { OperatorBatchImport } from "./operator-batch-import";
import { AdminBar, AdminHeading, AdminMetric, AdminMetrics, AdminPanel } from "@/components/operator/admin-ui";

type Kind = "boletos" | "baixas";
const KINDS: Record<Kind, { title: string; when: string; columns: string; template: string }> = {
  boletos: {
    title: "Registrar boletos",
    when: "Parcelas sem boleto registrado.",
    columns: "link_boleto e, se disponível, linha_digitável",
    template: "Modelo de parcelas sem boleto",
  },
  baixas: {
    title: "Registrar pagamentos",
    when: "Pagamentos feitos fora do Asaas.",
    columns: "data_pagamento (dd/mm/aaaa) e, se necessário, valor_recebido",
    template: "Modelo de parcelas em aberto",
  },
};

export default async function OperatorBatchPage({ searchParams }: { searchParams: Promise<{ tipo?: string }> }) {
  const { client, membership } = await requireOperator();
  const params = await searchParams;
  const canFinance = operatorCan(membership.operator_role, "finance");
  const { data: summaryRows, error } = await client.rpc("billing_summary", { p_store_id: null });
  const summary = new Map(
    ((summaryRows ?? []) as { bucket: string; installment_count: number; amount_cents: number }[]).map((row) => [
      row.bucket,
      { count: Number(row.installment_count), cents: Number(row.amount_cents) },
    ]),
  );
  const kind: Kind = params.tipo === "baixas" || params.tipo === "boletos" ? params.tipo : "boletos";
  const task = KINDS[kind];
  return (
    <>
      <div className="views-bar">
        <span className="v-label">Cobrança</span>
        <Link className="btn btn-sm" href="/operador/cobrancas">
          <Icon name="arrowL" size={13} />
          Voltar às parcelas
        </Link>
      </div>
      <AdminHeading
        title="Importar planilha"
        description="Traga parcelas de fora do sistema para cobrar junto com as demais. Confira a prévia e os erros antes de importar."
        actions={
          <>
            <Link className="btn" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}>
              <Icon name="download" size={14} />
              Baixar modelo CSV
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Sem boleto"
          value={error ? "—" : (summary.get("no_boleto")?.count ?? "—")}
          hint="Parcelas que precisam de link"
        />
        <AdminMetric label="Em aberto" value={error ? "—" : (summary.get("open")?.count ?? "—")} hint="Parcelas aguardando pagamento" />
        <AdminMetric
          label="Vencidas"
          value={error ? "—" : (summary.get("overdue")?.count ?? "—")}
          hint={error ? "indisponível" : formatCents(summary.get("overdue")?.cents ?? 0)}
        />
      </AdminMetrics>
      <AdminPanel className="is-flush">
        <AdminBar>
          <nav className="tabs" aria-label="Tipo de atualização">
            {(Object.keys(KINDS) as Kind[]).map((key) => (
              <Link className={`tab${key === kind ? " active" : ""}`} key={key} href={`/operador/cobrancas/lote?tipo=${key}`}>
                {KINDS[key].title}
              </Link>
            ))}
          </nav>
        </AdminBar>
        <div className="d-section">
          <h3>1. Baixe e preencha o modelo</h3>
          <p>
            Colunas necessárias: <strong>{task.columns}</strong>. Arquivos CSV aceitam ponto e vírgula ou vírgula.
          </p>
          <a className="btn btn-primary" href={`/operador/cobrancas/lote/modelo?tipo=${kind}`}>
            <Icon name="download" size={14} />
            {task.template}
          </a>
        </div>
        <div className="d-section">
          <h3>2. Envie, confira e aplique</h3>
          {canFinance ? (
            <OperatorBatchImport key={kind} kind={kind} />
          ) : (
            <p className="notice warning">Seu perfil pode baixar o modelo, mas não aplicar a planilha.</p>
          )}
        </div>
      </AdminPanel>
    </>
  );
}
