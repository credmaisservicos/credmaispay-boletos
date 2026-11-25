import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { resolveBureauSubmission } from "@/app/actions/bureau";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { CountUp } from "@/components/operator/count-up";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import "./relatorio.css";

/** Result of one consultation seen by the operator (any origin). Pending ones refresh until finished. */
export default async function OperatorBureauResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; reconciliada?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, membership } = await requireOperator();
  const query = await searchParams;
  const { data: result, error: auditError } = await client.rpc("get_bureau_consultation_result", { p_consultation_id: id });
  if (auditError?.code === "P0002" || auditError?.code === "42501") notFound();
  if (auditError) throw new Error("Não foi possível registrar o acesso ao resultado do bureau.");
  const [{ data: fetchedRow }, { data: names }] = await Promise.all([
    client.from("bureau_consultations").select("id, source, application_id, document, document_type, items, status, provider_cost_cents, purpose, error_code, provider_id, cached_at, reused_from, created_at").eq("id", id).maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (!fetchedRow) notFound();
  const row = { ...fetchedRow, results: result };
  const nameOf = Object.fromEntries((names ?? []).map((item) => [item.code, item.name]));
  const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
  const doc = row.document_type === "cpf" ? formatCpf(row.document) : formatCnpj(row.document);

  const resultItems = (Array.isArray(row.results) ? row.results : []) as { item: string; erro: unknown }[];
  const failed = resultItems.filter((result) => result.erro).length;
  return <div className="page-content ob-page">
    {row.status === "processando" && <BureauPoller ids={[row.id]} />}
    <header className="ob-card ob-dark bq-head om-rise">
      <div className="bq-id">
        <p className="ob-label"><Link href="/operador/consultas">Consultas de crédito</Link> · {formatDateTime(row.created_at)}</p>
        <h1>{row.document_type.toUpperCase()} {doc}</h1>
        <p className="ob-label">{row.items.map((code: string) => nameOf[code] ?? code).join(", ")}{row.purpose ? ` · finalidade: ${row.purpose}` : ""}</p>
        <div className="ob-chips"><span className={`status-pill ${tone}`}>{row.status === "processando" && <Loader2 size={12} className="mr-1 inline animate-spin" />}{label}</span></div>
        <div className="ob-acts">
          {row.status === "concluido" && row.provider_id && <a className="ob-btn is-dark" href={`/api/consultas/${row.id}/pdf`}><Download size={14} /> Baixar PDF</a>}
          {row.application_id && <Link className="ob-btn" href={`/operador/solicitacoes/${row.application_id}#bureau`}>Abrir a ficha</Link>}
          <Link className="ob-btn" href="/operador/consultas">Voltar às consultas</Link>
        </div>
      </div>
      <dl className="bq-facts">
        <div><dt>Custo para a CredMaisPay</dt><dd className="ob-big">{row.provider_cost_cents == null ? "—" : <CountUp value={Number(row.provider_cost_cents)} format="brl" />}</dd></div>
        <div><dt>Itens consultados</dt><dd>{row.items.length}{row.status === "concluido" ? ` · ${resultItems.length - failed} com resultado${failed ? `, ${failed} sem retorno` : ""}` : ""}</dd></div>
      </dl>
    </header>
    {query.erro === "limite" && <div className="form-error" role="alert">O birô está ocupado. Tente de novo em alguns minutos.</div>}
    {query.erro === "provedor" && <div className="form-error" role="alert">O birô não respondeu. A situação da consulta aparece abaixo.</div>}
    {query.erro === "incerto" && <div className="form-error" role="alert">O birô pode ter recebido a solicitação. Não inicie outra consulta; o envio está sendo reconciliado.</div>}
    {query.erro === "reconciliacao" && <div className="form-error" role="alert">Não foi possível salvar a reconciliação. Confira o protocolo e tente novamente.</div>}
    {query.reconciliada === "1" && <p className="info-banner" role="status">Reconciliação registrada e auditada.</p>}
    {row.reused_from && row.cached_at && <p className="info-banner" role="status">Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova busca.</p>}
    {row.status === "processando" && row.error_code === "provider_submission_uncertain" && !row.provider_id && <section className="ob-card" aria-labelledby="bureau-reconcile-title">
      <h2 id="bureau-reconcile-title">Reconciliação necessária</h2>
      <p className="ob-quiet">O provedor pode ter aceitado a solicitação sem devolver o protocolo. Não refaça a consulta. Confira o painel do provedor antes de escolher uma ação.</p>
      {operatorCan(membership.operator_role ?? "admin", "admin") ? <div className="mt-3 grid gap-4">
        <form action={resolveBureauSubmission} className="grid gap-3">
          <input type="hidden" name="consultation_id" value={row.id} /><input type="hidden" name="resolution" value="provider_id" />
          <label className="form-field">Protocolo encontrado no provedor<input name="provider_id" autoComplete="off" maxLength={120} pattern="[A-Za-z0-9_-]{1,120}" required /></label>
          <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" name="sandbox" /> O protocolo pertence ao ambiente de teste</label>
          <button className="button-secondary" type="submit">Associar protocolo e consultar resultado</button>
        </form>
        <form action={resolveBureauSubmission} className="grid gap-3 border-t border-[var(--line)] pt-4">
          <input type="hidden" name="consultation_id" value={row.id} /><input type="hidden" name="resolution" value="confirmed_not_submitted" />
          <label className="inline-flex items-start gap-2 text-sm"><input type="checkbox" name="confirm_not_submitted" required /> Confirmei no painel do provedor que a consulta não foi criada. Autorizo o estorno do saldo.</label>
          <button className="button-secondary" type="submit">Confirmar ausência e estornar</button>
        </form>
      </div> : <p className="form-microcopy">Um administrador precisa conferir o painel do provedor e reconciliar esta solicitação.</p>}
    </section>}
    {row.status === "processando" && row.error_code === "provider_submission_uncertain" && row.provider_id && <section className="ob-card"><p className="ob-quiet">O protocolo foi recuperado e o resultado está sendo consultado automaticamente.</p></section>}
    {row.status === "processando" && row.error_code !== "provider_submission_uncertain" && <section className="ob-card"><p className="ob-quiet"><span className="om-live" aria-hidden="true" /> Consultando os birôs. A página atualiza sozinha.</p></section>}
    {row.status === "erro" && <section className="ob-card"><h2>A consulta falhou</h2><p className="ob-label">{row.error_code ? `Código ${row.error_code}. ` : ""}Faça uma nova consulta pela tela de consultas.</p></section>}
    {row.status === "concluido" && resultItems.length > 0 && <ul className="bq-items" aria-label="Itens da consulta">{resultItems.map((result, index) => <li key={`${result.item}-${index}`} className={result.erro ? "is-bad" : ""}>{nameOf[result.item] ?? result.item}{result.erro ? " · sem retorno" : ""}</li>)}</ul>}
    {row.status === "concluido" && <div className="bq-report"><BureauResultView results={row.results} names={nameOf} /></div>}
    <p className="bq-note">Informação de apoio. A decisão de crédito continua com o analista. Os resultados do birô não são enviados à IA.</p>
  </div>;
}
