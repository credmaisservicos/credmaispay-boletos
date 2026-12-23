import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { refreshBureauCatalog } from "@/app/actions/bureau";
import { AdminAlert, AdminHeading, AdminMetric, AdminMetrics, AdminScreen } from "@/components/operator/admin-ui";
import { formatCents } from "@/lib/ui/labels";
import { loadBureauView, CONSULT_ERRORS, CATALOG } from "./bureau-view";
import { BureauWallets } from "./bureau-wallets";
import { BureauNewConsultation } from "./bureau-new-consultation";
import { BureauHistory } from "./bureau-history";
import { BureauCosts } from "./bureau-costs";

export default async function OperatorBureauPage({
  searchParams,
}: {
  searchParams: Promise<{
    mes?: string;
    loja?: string;
    origem?: string;
    erro?: string;
    ajuste?: string;
    catalogo?: string;
    documento?: string;
    ref?: string;
    pagina?: string;
    loja_pagina?: string;
    q?: string;
  }>;
}) {
  const view = await loadBureauView({
    searchParams,
  });
  const {
    isAdmin,
    params,
    monthLabel,
    balanceError,
    storesError,
    totals,
    totalsError,
    storeCost,
    operatorCost,
    lowCount,
    totalConsultas,
    costPerConsult,
  } = view;
  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Operação · crédito"
        title="Consultas de crédito"
        description="Quanto cada loja gastou consultando CPFs e quanto ainda tem de saldo."
        actions={
          <details className="op-menu">
            <summary className="a2-button is-secondary">Mais</summary>
            <div className="menu">
              <Link href="#nova-consulta">Nova consulta</Link>
              <Link href="#cs-historico">Histórico de consultas</Link>
              <Link href="#cs-custos">Custos e vendas</Link>
              <Link href="/operador/configuracoes/consultas">Preços e pacotes</Link>
              {isAdmin && (
                <form action={refreshBureauCatalog}>
                  <button type="submit">
                    <RefreshCw size={14} aria-hidden="true" />
                    Atualizar catálogo
                  </button>
                </form>
              )}
            </div>
          </details>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Custo por consulta"
          value={costPerConsult == null ? "—" : formatCents(costPerConsult)}
          hint="bureau de crédito, por CPF consultado"
        />
        <AdminMetric
          label={`Consultas em ${monthLabel}`}
          value={totalConsultas == null ? "—" : totalConsultas.toLocaleString("pt-BR")}
          hint="nas lojas listadas abaixo"
        />
        <AdminMetric
          label={`Gasto em ${monthLabel}`}
          value={totalsError || !totals ? "—" : formatCents(storeCost + operatorCost)}
          hint="todas as origens"
        />
        <AdminMetric
          label="Lojas com saldo baixo"
          value={balanceError || storesError ? "—" : lowCount}
          hint={lowCount ? "abaixo do limite configurado" : "nenhuma abaixo do limite"}
        />
      </AdminMetrics>
      {params.catalogo && (
        <AdminAlert tone={params.catalogo === "failed" || params.catalogo === "not_configured" ? "warning" : "success"}>
          {CATALOG[params.catalogo] ?? CATALOG.failed}
        </AdminAlert>
      )}
      {params.ajuste && <AdminAlert tone="success">Ajuste de saldo registrado.</AdminAlert>}
      {params.erro && !CONSULT_ERRORS[params.erro] && (
        <AdminAlert tone="danger">
          {params.erro === "ajuste-saldo"
            ? "O ajuste deixaria o saldo negativo."
            : "Confira a loja, o valor (ex.: 50,00 ou -50,00) e o motivo (3 a 300 caracteres)."}
        </AdminAlert>
      )}

      <BureauWallets view={view} />

      <BureauNewConsultation view={view} />

      <BureauHistory view={view} />

      <BureauCosts view={view} />
    </AdminScreen>
  );
}
