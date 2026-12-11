import { PageHeader } from "@/components/chronicle/page-header";
import "../bureau.css";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Download } from "lucide-react";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { StoreBureauStatus } from "@/components/store/store-status";
import { StoreCrumb } from "@/components/store/store-crumb";
import { bureauHistoryHref, readBureauHistoryFilters } from "@/lib/bureau/store-filters";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCpf, formatCents, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";

/** Result of one store consultation (RLS limits it to the own store). Pending ones refresh until finished. */
export default async function StoreBureauResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string; historico?: string | string[] }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId, membership } = await requireStore();
  if (!storeCan(membership, "consultas_ler")) redirect("/loja?permissao=1");
  const query = await searchParams;
  const historyQuery = typeof query.historico === "string" ? query.historico : undefined;
  const historyParams = new URLSearchParams(historyQuery);
  historyParams.delete("cpf"); // Only the sealed document search is accepted on a return link.
  const historyHref = bureauHistoryHref(readBureauHistoryFilters(Object.fromEntries(historyParams)));
  const history = <StoreCrumb parent="Histórico e extrato" href={`${historyHref}${historyQuery !== undefined ? "#consultas" : ""}`}>Laudo</StoreCrumb>;
  const { data: result, error: auditError } = await client.rpc("get_bureau_consultation_result", { p_consultation_id: id });
  if (auditError?.code === "P0002" || auditError?.code === "42501") notFound();
  if (auditError) return <div className="chronicle-page chronicle-queue store-list-page bureau-module bureau-report"><PageHeader title="Laudo de consulta" lead={history} /><ErrorNote retry>Não foi possível registrar o acesso. Atualize para tentar abrir o laudo.</ErrorNote></div>;
  const [{ data: fetchedRow, error }, { data: names, error: namesError }] = await Promise.all([
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, sandbox, error_code, provider_id, provider_ref, cached_at, reused_from, created_at, finished_at").eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (error) return <div className="chronicle-page chronicle-queue store-list-page bureau-module bureau-report"><PageHeader title="Laudo de consulta" lead={history} /><ErrorNote retry>Não foi possível carregar esta consulta.</ErrorNote></div>;
  if (!fetchedRow) notFound();
  const row = { ...fetchedRow, results: result };
  const nameOf = Object.fromEntries((names ?? []).map((item) => [item.code, item.name]));
  const doc = row.document_type === "cpf" ? formatCpf(row.document) : formatCnpj(row.document);
  const { data: customer } = row.document_type === "cpf" ? await client.from("customers").select("id").eq("store_id", storeId).eq("cpf", row.document).maybeSingle() : { data: null };
  const preview = await isPreviewMode();
  const processing = row.status === "processando";
  const uncertain = processing && (query.erro === "incerto" || row.error_code === "provider_submission_uncertain");
  const canConsult = storeCan(membership, "consultas_fazer");
  const charged = Number(row.charged_cents), refunded = Number(row.refunded_cents);

  return <div className="chronicle-page chronicle-queue store-list-page bureau-module bureau-report">
    {!preview && processing && <BureauPoller ids={[row.id]} />}
    <PageHeader title="Laudo de consulta" lead={history} description={`${row.document_type.toUpperCase()} ${doc} · ${formatDateTime(row.created_at)}`} actions={<>
      {row.status === "concluido" && row.provider_id && <a className="chronicle-button" data-primary href={`/api/consultas/${row.id}/pdf`}><Download size={16} aria-hidden /> Baixar laudo em PDF</a>}
      {customer && <Link className="chronicle-button" href={`/loja/clientes/${customer.id}`}>Abrir ficha do cliente</Link>}
      {canConsult && !uncertain && <Link className="chronicle-button" href="/loja/consultas">Nova consulta</Link>}
    </>} />
    {namesError && <ErrorNote retry>Os nomes dos itens não puderam ser carregados. Os códigos originais estão sendo exibidos.</ErrorNote>}
    {query.erro === "limite" && <div className="form-error mb-4" role="alert">O birô está ocupado. Confira o custo e os estornos registrados no resumo antes de tentar uma nova consulta.</div>}
    {query.erro === "provedor" && <div className="form-error mb-4" role="alert">O birô não respondeu. A situação da consulta e os valores registrados aparecem no resumo abaixo.</div>}
    <section className="chronicle-widget" aria-labelledby="laudo-resumo">
      <div className="chronicle-widget-header"><h2 id="laudo-resumo">Situação e custo</h2><StoreBureauStatus status={row.status} /></div>
      <dl className="queue-summary">
        <div><dt>Custo líquido</dt><dd>{formatCents(charged - refunded)}</dd></div>
        <div><dt>Valor cobrado</dt><dd>{formatCents(charged)}</dd></div>
        <div><dt>Valor estornado</dt><dd>{formatCents(refunded)}</dd></div>
      </dl>
      {row.provider_ref && <p className="ob-quiet break-words">Protocolo {row.provider_ref}</p>}
      {row.sandbox && <p className="form-microcopy">Consulta de teste</p>}
      <p className="ob-quiet break-words">Itens solicitados · {row.items.map((code: string) => nameOf[code] ?? code).join(", ")}</p>
      {row.reused_from && row.cached_at && <p className="mt-2 text-xs font-semibold">Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova busca nos birôs. Para o dado de hoje, faça uma consulta nova marcando “Fazer consulta nova”.</p>}
      {uncertain ? <p className="form-error" role="alert">O birô pode ter recebido a solicitação. Aguarde a conferência da CredMaisPay antes de repetir a consulta para evitar cobrança duplicada.</p>
        : processing && <p className="form-microcopy" role="status">{preview ? "Demonstração de uma consulta em processamento." : "Alguns itens levam até dois minutos. Esta página atualiza automaticamente."}</p>}
      {row.status === "erro" && <div className="ob-acts"><Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Pedir ajuda com a consulta</Link></div>}
    </section>
    {processing && !uncertain && <section className="chronicle-widget lv-loading" aria-label="Resultado em preparo"><div className="chronicle-widget-header"><h2>Resultado</h2><span className="form-microcopy"><span className="om-live" aria-hidden="true" /> consultando</span></div>{row.items.map((code: string) => <div key={code} className="lv-loading-row"><span>{nameOf[code] ?? code}</span><i className="om-shimmer" aria-hidden="true" /></div>)}</section>}
    {/* Same data as before, laid out as one card per subject (score, lists, plain fields) by the page CSS. */}
    {row.status === "concluido" && <section className="lc-report grid min-w-0 gap-3" aria-labelledby="laudo-resultado"><h2 className="text-base font-bold" id="laudo-resultado">Resultado por item</h2><BureauResultView results={row.results} names={nameOf} /></section>}
    <p className="mt-3 text-xs text-muted">Informação de apoio. A decisão de crédito do crediário CredMaisPay continua com o analista.</p>
  </div>;
}
