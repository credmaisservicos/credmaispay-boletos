import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { CountUp } from "@/components/operator/count-up";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import "./relatorio.css";

/** Result of one consultation seen by the operator (any origin). Pending ones refresh until finished. */
export default async function OperatorBureauResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireOperator();
  const query = await searchParams;
  const audit = client.rpc as unknown as (this: typeof client, name: string, args: Record<string, unknown>) => PromiseLike<{ error: { code: string } | null }>;
  let auditError: { code: string } | null;
  try {
    ({ error: auditError } = await audit.call(client, "audit_bureau_consultation_access", { p_consultation_id: id }));
  } catch {
    throw new Error("Não foi possível registrar o acesso ao resultado do bureau.");
  }
  if (auditError?.code === "P0002" || auditError?.code === "42501") notFound();
  if (auditError) throw new Error("Não foi possível registrar o acesso ao resultado do bureau.");
  const [{ data: row }, { data: names }] = await Promise.all([
    client.from("bureau_consultations").select("id, source, application_id, document, document_type, items, status, provider_cost_cents, purpose, results, error_code, provider_id, cached_at, reused_from, created_at").eq("id", id).maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (!row) notFound();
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
    {row.reused_from && row.cached_at && <p className="info-banner" role="status">Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova busca.</p>}
    {row.status === "processando" && <section className="ob-card"><p className="ob-quiet"><span className="om-live" aria-hidden="true" /> Consultando os birôs. A página atualiza sozinha.</p></section>}
    {row.status === "erro" && <section className="ob-card"><h2>A consulta falhou</h2><p className="ob-label">{row.error_code ? `Código ${row.error_code}. ` : ""}Faça uma nova consulta pela tela de consultas.</p></section>}
    {row.status === "concluido" && resultItems.length > 0 && <ul className="bq-items" aria-label="Itens da consulta">{resultItems.map((result, index) => <li key={`${result.item}-${index}`} className={result.erro ? "is-bad" : ""}>{nameOf[result.item] ?? result.item}{result.erro ? " · sem retorno" : ""}</li>)}</ul>}
    {row.status === "concluido" && <div className="bq-report"><BureauResultView results={row.results} names={nameOf} /></div>}
    <p className="bq-note">Informação de apoio. A decisão de crédito continua com o analista. Os resultados do birô não são enviados à IA.</p>
  </div>;
}
