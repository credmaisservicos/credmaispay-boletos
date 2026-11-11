import Link from "next/link";
import { notFound } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { requireOperator } from "@/lib/operator/context";
import { formatCpf, formatCents, formatDateTime } from "@/lib/ui/labels";
import { formatCnpj } from "@/lib/validation/cnpj";

/** Result of one consultation seen by the operator (any origin). Pending ones refresh until finished. */
export default async function OperatorBureauResultPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ erro?: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { client } = await requireOperator();
  const query = await searchParams;
  const [{ data: row }, { data: names }] = await Promise.all([
    client.from("bureau_consultations").select("id, source, application_id, document, document_type, items, status, provider_cost_cents, purpose, results, error_code, provider_id, cached_at, reused_from, created_at").eq("id", id).maybeSingle(),
    client.from("bureau_items").select("code, name"),
  ]);
  if (!row) notFound();
  const nameOf = Object.fromEntries((names ?? []).map((item) => [item.code, item.name]));
  const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
  const doc = row.document_type === "cpf" ? formatCpf(row.document) : formatCnpj(row.document);

  return <div className="page-content">
    {row.status === "processando" && <BureauPoller ids={[row.id]} />}
    <div className="page-heading"><div><p className="eyebrow">Consulta de crédito</p><h1>{row.document_type.toUpperCase()} {doc}</h1>
      <p>{formatDateTime(row.created_at)} · {row.items.map((code: string) => nameOf[code] ?? code).join(", ")}{row.purpose ? ` · finalidade: ${row.purpose}` : ""}</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/operador/consultas">Voltar às consultas</Link>
        {row.application_id && <Link className="button-secondary" href={`/operador/solicitacoes/${row.application_id}#bureau`}>Abrir a ficha</Link>}
        {row.status === "concluido" && row.provider_id && <a className="button-primary" href={`/api/consultas/${row.id}/pdf`}><Download size={14} /> Baixar PDF</a>}</div>
    </div>
    {query.erro === "limite" && <div className="form-error mb-4" role="alert">O birô está ocupado. Tente de novo em alguns minutos.</div>}
    {query.erro === "provedor" && <div className="form-error mb-4" role="alert">O birô não respondeu. A situação da consulta aparece abaixo.</div>}
    <section className="detail-card mb-3"><div className="flex flex-wrap items-center justify-between gap-2">
      <span className={`status-pill ${tone}`}>{row.status === "processando" && <Loader2 size={12} className="mr-1 inline animate-spin" />}{label}</span>
      <span className="text-[12px]">Custo para a CredMaisPay {row.provider_cost_cents == null ? "—" : formatCents(Number(row.provider_cost_cents))}</span>
    </div>
      {row.reused_from && row.cached_at && <p className="mt-2 text-[12px] font-semibold">Resultado guardado de {formatDateTime(row.cached_at)}: este documento já tinha sido consultado, por isso não foi feita uma nova busca.</p>}
      {row.status === "processando" && <p className="mt-2 text-[12px] text-muted">Consultando os birôs. A página atualiza sozinha.</p>}
      {row.status === "erro" && <p className="mt-2 text-[12px] text-muted">A consulta falhou{row.error_code ? ` (${row.error_code})` : ""}.</p>}
    </section>
    {row.status === "concluido" && <BureauResultView results={row.results} names={nameOf} />}
    <p className="mt-3 text-[11px] text-muted">Informação de apoio. A decisão de crédito continua com o analista.</p>
  </div>;
}
