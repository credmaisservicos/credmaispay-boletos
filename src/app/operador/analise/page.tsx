import "./operator-analysis.css";
import { cpfHref } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { OperatorAnalysisControls, OperatorViewHeartbeat } from "./operator-analysis-controls";
import { OperatorDocumentViewer } from "./operator-document-viewer";
import { isPreviewMode } from "@/lib/preview/client";
import { AdminAlert } from "@/components/operator/admin-ui";
import { formatCents, formatCpf } from "@/lib/ui/labels";
import { loadAnalysisView } from "./analysis-view";
import { AnalysisSummary } from "./analysis-summary";
import { AnalysisLower } from "./analysis-lower";
import { AnalysisTools } from "./analysis-tools";
import { AnalysisDecision, AnalysisDecisionExtras } from "./analysis-decision";

export default async function AnalysisModePage({
  searchParams,
}: {
  searchParams: Promise<{
    id?: string;
    feito?: string;
    bureau?: string;
    capacidade?: string;
    queue_return?: string;
    limite?: string;
    seen?: string;
    erro?: string;
    restricao?: string;
  }>;
}) {
  const view = await loadAnalysisView({
    searchParams,
  });
  if ("early" in view) return view.early;
  const {
    params,
    queueReturn,
    returnLabel,
    canCredit,
    ordered,
    nextHref,
    application,
    customer,
    store,
    linkedLate,
    restriction,
    takenByOther,
    canDecide,
    viewers,
    viewerDocuments,
    position,
  } = view;
  return (
    <div className="seq open">
      <div className="seq-head">
        <Link className="icon-btn" href={queueReturn} aria-label={`Voltar para ${returnLabel}`}>
          <span aria-hidden="true">←</span>
        </Link>
        <div>
          <h2>Analisar em sequência</h2>
          <div className="small" style={{ color: "#9db8dc" }}>
            Ficha {position || 1} de {ordered.length} · {application.protocol} · {store?.name ?? "Loja"}
          </div>
        </div>
        <div className="seq-prog">
          <div className="progress-track">
            <div
              className="progress-fill"
              style={{ width: `${ordered.length ? Math.round(((position - 1) / ordered.length) * 100) : 0}%` }}
            />
          </div>
        </div>
        <span className="small" style={{ color: "#c9dbf2" }}>
          A aprovar · I informação · R recusar · Esc sair
        </span>
      </div>
      <div className="credit-analysis-page">
        <OperatorViewHeartbeat applicationId={application.id} />
        {(params.feito || params.limite || params.restricao === "ok" || params.capacidade === "ok") && (
          <div className="analysis-feedback" role="status">
            {params.feito
              ? "Decisão registrada. A próxima ficha está aberta."
              : params.limite
                ? "Limite do CPF salvo."
                : params.restricao === "ok"
                  ? "CPF incluído na lista interna."
                  : "Ajuste de capacidade registrado."}
          </div>
        )}
        {(params.restricao && params.restricao !== "ok") ||
        params.erro === "limite" ||
        (params.capacidade && params.capacidade !== "ok") ||
        viewers.length > 0 ||
        restriction ||
        takenByOther ||
        linkedLate.length > 0 ? (
          <details className="analysis-alert-strip">
            <summary>
              <span className="analysis-alert-label">Atenção nesta ficha</span>
              {restriction && <span className="analysis-alert-chip is-warning">CPF em lista</span>}
              {takenByOther && <span className="analysis-alert-chip is-warning">Ficha assumida</span>}
              {linkedLate.length > 0 && <span className="analysis-alert-chip is-warning">Vínculos em atraso</span>}
              {viewers.length > 0 && <span className="analysis-alert-chip is-info">{viewers.length} visualizando</span>}
              {params.erro === "limite" && <span className="analysis-alert-chip is-danger">Limite não salvo</span>}
              {params.restricao && params.restricao !== "ok" && <span className="analysis-alert-chip is-danger">Restrição não salva</span>}
              {params.capacidade && params.capacidade !== "ok" && (
                <span className="analysis-alert-chip is-warning">Capacidade pendente</span>
              )}
            </summary>
            <ul>
              {params.restricao && params.restricao !== "ok" && (
                <li>
                  {params.restricao === "duplicado"
                    ? "Este CPF já está na lista de restrição."
                    : "Não foi possível incluir o aviso. Confira o motivo e a validade."}
                </li>
              )}
              {params.erro === "limite" && <li>Não foi possível salvar o limite. Confira o valor.</li>}
              {params.capacidade && params.capacidade !== "ok" && <li>Confira o ajuste de capacidade e tente novamente.</li>}
              {viewers.length > 0 && (
                <li>
                  {viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta.
                </li>
              )}
              {restriction && (
                <li>
                  <strong>CPF na lista interna:</strong> {restriction.reason}. Este sinal não bloqueia a análise.
                </li>
              )}
              {takenByOther && <li>Outra pessoa assumiu esta solicitação. Só ela ou um administrador pode decidir.</li>}
              {linkedLate.length > 0 && (
                <li>
                  <strong>Vínculos com parcelas vencidas:</strong>{" "}
                  {linkedLate.map((link) => formatCpf(link.other) + " · " + formatCents(link.overdue)).join(" · ")}.{" "}
                  <Link href={cpfHref(customer!.cpf) + "#mesma-pessoa"}>Conferir vínculos</Link>
                </li>
              )}
            </ul>
          </details>
        ) : null}
        {params.feito && <AdminAlert tone="success">Decisão registrada. A próxima ficha da sequência está aberta.</AdminAlert>}
        {params.limite && <AdminAlert tone="success">Limite do CPF salvo.</AdminAlert>}
        {params.restricao === "ok" && (
          <AdminAlert tone="success">CPF incluído na lista interna. É um aviso; a decisão continua sendo sua.</AdminAlert>
        )}
        {params.restricao && params.restricao !== "ok" && (
          <AdminAlert tone="danger">
            {params.restricao === "duplicado"
              ? "Este CPF já está na lista de restrição."
              : "Não foi possível incluir o aviso. Confira o motivo e a validade."}
          </AdminAlert>
        )}
        {params.erro === "limite" && <AdminAlert tone="danger">Não foi possível salvar o limite. Confira o valor.</AdminAlert>}
        {params.capacidade && (
          <AdminAlert tone={params.capacidade === "ok" ? "success" : "warning"}>
            {params.capacidade === "ok" ? "Ajuste de capacidade registrado." : "Confira o ajuste de capacidade e tente novamente."}
          </AdminAlert>
        )}
        {viewers.length > 0 && (
          <AdminAlert tone="info">
            {viewers.join(", ")} também {viewers.length > 1 ? "estão" : "está"} com esta ficha aberta.
          </AdminAlert>
        )}
        {restriction && (
          <AdminAlert tone="warning">
            <strong>CPF na lista interna:</strong> {restriction.reason}. Este sinal não bloqueia a análise.
          </AdminAlert>
        )}
        {takenByOther && (
          <AdminAlert tone="warning">Outra pessoa assumiu esta solicitação. Só ela ou um administrador pode decidir.</AdminAlert>
        )}
        {linkedLate.length > 0 && (
          <AdminAlert tone="warning">
            <strong>Vínculos com parcelas vencidas:</strong>{" "}
            {linkedLate.map((link) => formatCpf(link.other) + " · " + formatCents(link.overdue)).join(" · ")}.{" "}
            <Link href={cpfHref(customer!.cpf) + "#mesma-pessoa"}>Conferir vínculos</Link>
          </AdminAlert>
        )}

        <OperatorAnalysisControls nextHref={nextHref} queueReturn={queueReturn} canDecide={canDecide} showButtons={false} />
        <div className="seq-grid">
          <main className="seq-col facts">
            <AnalysisSummary view={view} />

            <AnalysisLower view={view} />

            <AnalysisTools view={view} />

            <AnalysisDecisionExtras view={view} />
          </main>

          <section className="seq-col doc" aria-label="Documento">
            <h2 className="screen-reader-only">Documento</h2>
            <OperatorDocumentViewer
              key={application.id}
              documents={viewerDocuments}
              canCredit={canCredit}
              preview={await isPreviewMode()}
            />
          </section>

          <aside className="seq-col decide" aria-label="Decisão de crédito">
            <AnalysisDecision view={view} />
          </aside>
        </div>
      </div>
    </div>
  );
}
