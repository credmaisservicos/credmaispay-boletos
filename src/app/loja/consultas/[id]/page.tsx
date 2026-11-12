import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCpf, formatCents, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";
import { ErrorNote } from "@/components/ui";
import { isPreviewMode } from "@/lib/preview/client";

/** Result of one store consultation (RLS limits it to the own store). Pending ones refresh until finished. */
export default async function StoreBureauResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client, storeId, membership } = await requireStore();
  if (!storeCan(membership, "vender") && !storeCan(membership, "financeiro")) redirect("/loja?permissao=1");
  const query = await searchParams;
  const [{ data: row, error }, { data: names, error: namesError }] = await Promise.all([
    client.from("bureau_consultations").select("id, document, document_type, items, status, charged_cents, refunded_cents, results, sandbox, error_code, provider_id, provider_ref, cached_at, reused_from, created_at, finished_at").eq("id", id).eq("store_id", storeId).maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (error) return <div className="page-content store-list-page store-bureau"><h1>Consulta de crédito</h1><ErrorNote retry>Não foi possível carregar esta consulta.</ErrorNote><Link className="button-secondary" href="/loja/consultas/historico">Voltar ao histórico</Link></div>;
  if (!row) notFound();
  const nameOf = Object.fromEntries((names ?? []).map((item) => [item.code, item.name]));
  const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
  const doc = row.document_type === "cpf" ? formatCpf(row.document) : formatCnpj(row.document);
  const { data: customer } = row.document_type === "cpf" ? await client.from("customers").select("id").eq("store_id", storeId).eq("cpf", row.document).maybeSingle() : { data: null };
  const preview = await isPreviewMode();

  return <div className="page-content store-list-page store-bureau ob-page lv-page">
    {!preview && row.status === "processando" && <BureauPoller ids={[row.id]} />}
    <div className="ob-hello"><div><p>Consulta de crédito · {formatDateTime(row.created_at)}</p><h1>{row.document_type.toUpperCase()} {doc}</h1>
      <p>{row.items.map((code: string) => nameOf[code] ?? code).join(", ")}</p></div>
      <div className="ob-acts"><Link className="ob-btn" href="/loja/consultas/historico">Voltar ao histórico</Link>{customer && <Link className="ob-btn" href={`/loja/clientes/${customer.id}`}>Abrir cliente</Link>}{storeCan(membership, "vender") && storeCan(membership, "consultas") && <Link className="ob-btn" href="/loja/consultas">Nova consulta</Link>}
        {row.status === "concluido" && row.provider_id && <a className="ob-btn is-dark" href={`/api/consultas/${row.id}/pdf`}><Download size={14} aria-hidden /> Baixar PDF</a>}</div>
    </div>
    {namesError && <ErrorNote retry>Os nomes dos itens não puderam ser carregados. Os códigos originais estão sendo exibidos.</ErrorNote>}
    {query.erro === "limite" && <div className="form-error mb-4" role="alert">O birô está ocupado. Confira o custo e os estornos registrados no resumo antes de tentar uma nova consulta.</div>}
    {query.erro === "provedor" && <div className="form-error mb-4" role="alert">O birô não respondeu. A situação da consulta e os valores registrados aparecem no resumo abaixo.</div>}
    <section className="ob-card ob-dark"><div className="flex flex-wrap items-center justify-between gap-2">
      <span className={`status-pill ${tone}`}>{row.status === "processando" && <Loader2 size={12} className="mr-1 inline animate-spin" />}{label}</span>
      <span className="text-[12px]">Cobrado {formatCents(Number(row.charged_cents))} · estornado {formatCents(Number(row.refunded_cents))} · custo líquido {formatCents(Number(row.charged_cents) - Number(row.refunded_cents))}{row.sandbox ? " · teste (sandbox)" : ""}</span>
    </div>
      {row.reused_from && row.cached_at && <p className="mt-2 text-[12px] font-semibold">Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova busca nos birôs. Para o dado de hoje, faça uma consulta nova marcando “Fazer consulta nova”.</p>}
      {row.status === "processando" && <p className="mt-2 text-[12px] text-muted">{preview ? "Demonstração de uma consulta em processamento. Nenhum birô será consultado." : "Consultando os birôs. Alguns itens levam até 2 minutos; esta página atualiza sozinha."}</p>}
      {row.status === "erro" && <p className="mt-2 text-[12px] text-muted">A consulta falhou. O resumo informa o estorno já registrado no saldo. Se houver diferença no valor esperado, <Link className="button-secondary" href="/loja/suporte#novo">fale com a CredMaisPay</Link>.</p>}
    </section>
    {row.status === "processando" && <section className="ob-card lv-loading" aria-label="Resultado em preparo"><div className="ob-head"><h2>Resultado</h2><span className="ob-quiet"><span className="om-live" aria-hidden="true" /> consultando</span></div>{row.items.map((code: string) => <div key={code} className="lv-loading-row"><span>{nameOf[code] ?? code}</span><i className="om-shimmer" aria-hidden="true" /></div>)}</section>}
    {row.status === "concluido" && <BureauResultView results={row.results} names={nameOf} />}
    <p className="mt-3 text-[11px] text-muted">Informação de apoio. A decisão de crédito do crediário CredMaisPay continua com o analista.</p>
  </div>;
}
