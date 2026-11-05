import Link from "next/link";
import { Headset } from "lucide-react";
import { answerCustomerRequest } from "@/app/actions/customer-requests";
import { ErrorNote, FilterChips } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { selectByIds } from "@/lib/queries/batch";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import { QuickReplies } from "@/components/operator/quick-replies";

const KINDS: Record<string, string> = { renegociacao: "Renegociação", segunda_via: "Segunda via", atualizar_dados: "Atualizar dados", duvida: "Dúvida", outro: "Outro", mudar_vencimento: "Mudar vencimento", cancelamento: "Cancelamento", comprovante: "Comprovante", golpe: "Possível golpe", nao_reconheco: "Não reconhece a compra" };

/** Requests sent by customers from the customer app; the answer goes to them by WhatsApp/e-mail. */
export default async function CustomerRequestsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; respondido?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const filter = ["abertos", "todos", "nao-reconhece"].includes(params.filtro ?? "") ? params.filtro! : "abertos";
  let query = client.from("customer_requests").select("id, cpf, customer_name, store_id, sale_id, kind, message, status, response, created_at, responded_at").order("created_at", { ascending: false }).limit(200);
  if (filter === "abertos") query = query.eq("status", "open");
  if (filter === "nao-reconhece") query = query.eq("kind", "nao_reconheco");
  const [{ data, error }, { data: replies }] = await Promise.all([query, client.from("reply_templates").select("id, title, body").order("title").limit(200)]);
  const rows = data ?? [];
  const [{ data: stores }, { data: sales }] = await Promise.all([
    selectByIds<{ id: string; name: string }>(client, "stores", "id, name", rows.flatMap((row) => row.store_id ? [row.store_id] : [])),
    selectByIds<{ id: string; application_id: string }>(client, "sales", "id, application_id", rows.flatMap((row) => row.sale_id ? [row.sale_id] : [])),
  ]);
  const storeName = new Map(stores.map((row) => [row.id, row.name]));
  const { data: attachments } = await selectByIds<{ id: string; request_id: string; mime_type: string; created_at: string }>(client, "customer_request_attachments", "id, request_id, mime_type, created_at", rows.map((row) => row.id), "request_id");
  const appOfSale = new Map(sales.map((row) => [row.id, row.application_id]));
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Painel do operador</p><h1>Atendimento ao cliente</h1><p>Pedidos feitos pelos clientes no app (renegociação, segunda via, dados e dúvidas). A resposta chega a eles pelo app, WhatsApp e e-mail.</p></div></div>
    {params.respondido && <div className="info-banner" role="status">{params.respondido === "app" ? "Resposta salva. Ela aparece no app do cliente, mas não foi possível avisar por WhatsApp ou e-mail." : "Resposta enviada ao cliente."}</div>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "salvar" ? "Não foi possível salvar a resposta. O pedido pode já ter sido encerrado; atualize a página." : "Escreva a resposta (2 a 2000 caracteres)."}</div>}
    <FilterChips active={filter} items={[{ key: "abertos", label: "Aguardando resposta", href: "/operador/atendimentos" }, { key: "nao-reconhece", label: "Não reconhece a compra", href: "/operador/atendimentos?filtro=nao-reconhece" }, { key: "todos", label: "Todos", href: "/operador/atendimentos?filtro=todos" }]} />
    {error && <ErrorNote retry>Não foi possível carregar os pedidos.</ErrorNote>}
    {!error && rows.length === 0 && <p className="empty-state">{filter === "abertos" ? "Nenhum pedido esperando resposta." : "Nenhum pedido neste filtro."}</p>}
    {rows.length === 200 && <p className="form-microcopy">Mostrando os 200 pedidos mais recentes.</p>}
    <div className="grid gap-3">{rows.map((row) => <section key={row.id} className={`detail-card ${row.kind === "nao_reconheco" ? "action-card" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2><Headset size={15} className="mr-1 inline" />{KINDS[row.kind] ?? row.kind} · {row.customer_name}</h2>
        <p className="mt-1 text-[11px] text-muted">CPF {formatCpf(row.cpf)} · {formatDateTime(row.created_at)}{row.store_id ? ` · ${storeName.get(row.store_id) ?? ""}` : ""} · <Link className="table-link" href={`/operador/cpf/${row.cpf}`}>ficha do cliente</Link>{row.sale_id && appOfSale.get(row.sale_id) ? <> · <Link className="table-link" href={`/operador/solicitacoes/${appOfSale.get(row.sale_id)}`}>venda</Link></> : null}</p></div>
        <span className="inline-actions !gap-1">{row.kind === "nao_reconheco" && <span className="status-pill status-declined">Não reconhece a compra</span>}<span className={`status-pill ${row.status === "open" ? "status-pending" : "status-approved"}`}>{row.status === "open" ? "Aguardando" : row.status === "answered" ? "Respondido" : "Encerrado"}</span></span></div>
      <p className="decision-reason mt-2">{row.message}</p>
      {attachments.filter((file) => file.request_id === row.id).length > 0 && <p className="mt-1 text-[12px]">Anexos: {attachments.filter((file) => file.request_id === row.id).map((file, index) => <a key={file.id} className="table-link mr-2" href={`/api/operador/anexo/${file.id}`} target="_blank" rel="noreferrer">{file.mime_type === "application/pdf" ? "PDF" : "foto"} {index + 1}</a>)}</p>}
      {row.response && <p className="status-explainer"><strong>Resposta ({formatDateTime(row.responded_at!)}):</strong> {row.response}</p>}
      {row.status !== "closed" && <form action={answerCustomerRequest} className="decision-form mt-2">
        <input type="hidden" name="id" value={row.id} />
        <div className="form-field"><label htmlFor={`resp-${row.id}`}>Resposta ao cliente</label><QuickReplies target={`resp-${row.id}`} replies={replies ?? []} vars={{ nome: row.customer_name, loja: row.store_id ? storeName.get(row.store_id) : undefined }} /><textarea id={`resp-${row.id}`} name="response" rows={2} required minLength={2} maxLength={2000} /></div>
        <div className="inline-actions"><button className="button-primary" type="submit">Responder</button><button className="button-secondary" type="submit" name="close" value="1">Responder e encerrar</button></div>
      </form>}
    </section>)}</div>
  </div>;
}
