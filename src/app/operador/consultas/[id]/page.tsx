import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { resolveBureauSubmission } from "@/app/actions/bureau";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { AdminAlert, AdminBadge, AdminHeading, AdminMetric, AdminMetrics, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import "../operator-consultation-detail.css";

export default async function OperatorBureauResultPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ erro?: string; reconciliada?: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership } = await requireOperator();
  const query = await searchParams;
  const { data: result, error: auditError } = await client.rpc("get_bureau_consultation_result", { p_consultation_id: id });
  if (auditError?.code === "P0002" || auditError?.code === "42501") notFound();
  if (auditError) throw new Error("Não foi possível registrar o acesso ao resultado do bureau.");
  const [{ data: fetchedRow }, { data: names }] = await Promise.all([
    client
      .from("bureau_consultations")
      .select(
        "id, source, application_id, document, document_type, items, status, provider_cost_cents, purpose, error_code, provider_id, cached_at, reused_from, created_at",
      )
      .eq("id", id)
      .maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (!fetchedRow) notFound();
  const row = { ...fetchedRow, results: result };
  const nameOf = Object.fromEntries((names ?? []).map((item) => [item.code, item.name]));
  const [label] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
  const doc = row.document_type === "cpf" ? formatCpf(row.document) : formatCnpj(row.document);
  const resultItems = (Array.isArray(row.results) ? row.results : []) as { item: string; erro: unknown }[];
  const failed = resultItems.filter((item) => item.erro).length;
  const tone: "neutral" | "info" | "success" | "warning" | "danger" =
    row.status === "concluido" ? "success" : row.status === "erro" ? "danger" : row.status === "processando" ? "info" : "warning";

  return (
    <AdminScreen>
      {row.status === "processando" && <BureauPoller ids={[row.id]} />}
      <AdminHeading
        eyebrow="Consulta de crédito"
        title={`${row.document_type.toUpperCase()} ${doc}`}
        description={`${row.items.map((code: string) => nameOf[code] ?? code).join(", ")} · ${formatDateTime(row.created_at)}${row.purpose ? ` · finalidade: ${row.purpose}` : ""}`}
        actions={
          <>
            <AdminBadge tone={tone}>
              {row.status === "processando" && <Loader2 size={12} className="a2-spin" aria-hidden="true" />} {label}
            </AdminBadge>
            {row.status === "concluido" && row.provider_id && (
              <a className="a2-button" href={`/api/consultas/${row.id}/pdf`}>
                <Download size={14} aria-hidden="true" /> Baixar PDF
              </a>
            )}
            {row.application_id && (
              <Link className="a2-button is-secondary" href={`/operador/solicitacoes/${row.application_id}#bureau`}>
                Abrir a ficha
              </Link>
            )}
            <Link className="a2-button is-secondary" href="/operador/consultas">
              Voltar às consultas
            </Link>
          </>
        }
      />
      <AdminMetrics>
        <AdminMetric
          label="Custo para a CredCompras"
          value={
            row.provider_cost_cents == null
              ? "—"
              : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(row.provider_cost_cents) / 100)
          }
        />
        <AdminMetric
          label="Itens consultados"
          value={row.items.length}
          hint={
            row.status === "concluido"
              ? `${resultItems.length - failed} com resultado${failed ? ` · ${failed} sem retorno` : ""}`
              : "resultado pendente"
          }
        />
        <AdminMetric label="Origem" value={row.source === "store" ? "Loja" : row.application_id ? "Análise" : "Avulsa"} />
      </AdminMetrics>
      {query.erro === "limite" && <AdminAlert tone="danger">O birô está ocupado. Tente de novo em alguns minutos.</AdminAlert>}
      {query.erro === "provedor" && <AdminAlert tone="danger">O birô não respondeu. A situação da consulta aparece abaixo.</AdminAlert>}
      {query.erro === "incerto" && (
        <AdminAlert tone="warning">
          O birô pode ter recebido a solicitação. Não inicie outra consulta; o envio está sendo reconciliado.
        </AdminAlert>
      )}
      {query.erro === "reconciliacao" && (
        <AdminAlert tone="danger">Não foi possível salvar a reconciliação. Confira o protocolo e tente novamente.</AdminAlert>
      )}
      {query.reconciliada === "1" && <AdminAlert tone="success">Reconciliação registrada e auditada.</AdminAlert>}
      {row.reused_from && row.cached_at && (
        <AdminAlert>
          Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova
          busca.
        </AdminAlert>
      )}
      {row.status === "processando" && row.error_code === "provider_submission_uncertain" && !row.provider_id && (
        <AdminPanel
          title="Reconciliação necessária"
          description="O provedor pode ter aceitado a solicitação sem devolver o protocolo. Não refaça a consulta; confira o painel do provedor antes de escolher uma ação."
        >
          {operatorCan(membership.operator_role, "admin") ? (
            <div className="a2-reconciliation-grid">
              <form action={resolveBureauSubmission} className="a2-consult-form">
                <input type="hidden" name="consultation_id" value={row.id} />
                <input type="hidden" name="resolution" value="provider_id" />
                <label className="a2-field">
                  Protocolo encontrado no provedor
                  <input name="provider_id" autoComplete="off" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" required />
                </label>
                <label className="a2-check-row">
                  <input type="checkbox" name="sandbox" />
                  <span>O protocolo pertence ao ambiente de teste</span>
                </label>
                <AdminSubmit className="a2-button">Associar protocolo e consultar resultado</AdminSubmit>
              </form>
              <form action={resolveBureauSubmission} className="a2-consult-form">
                <input type="hidden" name="consultation_id" value={row.id} />
                <input type="hidden" name="resolution" value="confirmed_not_submitted" />
                <label className="a2-check-row">
                  <input type="checkbox" name="confirm_not_submitted" required />
                  <span>Confirmei no painel do provedor que a consulta não foi criada. Autorizo o estorno do saldo.</span>
                </label>
                <AdminSubmit className="a2-button is-secondary">Confirmar ausência e estornar</AdminSubmit>
              </form>
            </div>
          ) : (
            <p className="a2-helptext">Um administrador precisa conferir o painel do provedor e reconciliar esta solicitação.</p>
          )}
        </AdminPanel>
      )}
      {row.status === "processando" && row.error_code === "provider_submission_uncertain" && row.provider_id && (
        <AdminAlert>O protocolo foi recuperado e o resultado está sendo consultado automaticamente.</AdminAlert>
      )}
      {row.status === "processando" && row.error_code !== "provider_submission_uncertain" && (
        <AdminAlert>
          <span className="a2-live-dot" aria-hidden="true" /> Consultando os birôs. A página atualiza sozinha.
        </AdminAlert>
      )}
      {row.status === "erro" && (
        <AdminPanel title="A consulta falhou">
          <p className="a2-helptext">{row.error_code ? `Código ${row.error_code}. ` : ""}Faça uma nova consulta pela tela de consultas.</p>
        </AdminPanel>
      )}
      {row.status === "concluido" && resultItems.length > 0 && (
        <AdminPanel title="Itens consultados">
          <ul className="a2-result-items" aria-label="Itens da consulta">
            {resultItems.map((item, index) => (
              <li key={`${item.item}-${index}`}>
                <AdminBadge tone={item.erro ? "danger" : "success"}>
                  {nameOf[item.item] ?? item.item}
                  {item.erro ? " · sem retorno" : " · com resultado"}
                </AdminBadge>
              </li>
            ))}
          </ul>
        </AdminPanel>
      )}
      {row.status === "concluido" && (
        <AdminPanel title="Resultado do bureau" description="Informação de apoio; a decisão de crédito continua com o analista.">
          <div className="a2-result-view">
            <BureauResultView results={row.results} names={nameOf} />
          </div>
        </AdminPanel>
      )}
      <AdminAlert>
        Uso responsável: os resultados do birô não são enviados à IA. Mantenha a finalidade registrada e a decisão humana documentada.
      </AdminAlert>
    </AdminScreen>
  );
}
