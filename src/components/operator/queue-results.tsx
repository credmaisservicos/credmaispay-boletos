import Link from "next/link";
import { ArrowRight, Clock3, Store } from "lucide-react";
import { ApplicationStatus } from "@/components/ui";
import { ListPagination } from "@/components/list-pagination";

export const QUEUE_PAGE_SIZE = 40;

export type QueueResultItem = {
  id: string;
  protocol: string;
  customerName: string;
  storeName: string;
  amount: string;
  description: string;
  installments: string;
  status: string;
  waiting: string;
  inStore: boolean;
  late: boolean;
  /** Time waiting over the response target (1 = at the target); drawn as a bar under the wait. */
  sla?: number;
  assigned: "mine" | "other" | null;
  aiLabel: string | null;
  aiClassName: string | null;
};

function SlaBar({ item }: { item: QueueResultItem }) {
  if (item.sla === undefined) return null;
  const tone = item.sla >= 1 ? " is-late" : item.sla >= .7 ? " is-near" : "";
  return <span className={`sla-bar${tone}`} role="img" aria-label={`${Math.round(item.sla * 100)}% da meta de resposta`}><i style={{ width: `${Math.min(100, Math.round(item.sla * 100))}%` }} /></span>;
}

function RowLabels({ item }: { item: QueueResultItem }) {
  return <span className="queue-result-labels">
    {item.inStore && <span className="priority-tag">Cliente na loja</span>}
    {item.assigned && <span className="priority-tag queue-assigned-tag">{item.assigned === "mine" ? "Com você" : "Atribuída"}</span>}
    {item.aiLabel && <span className={`priority-tag queue-ai-tag ${item.aiClassName ?? ""}`}>{item.aiLabel}</span>}
  </span>;
}

export function QueueResults({ items, totalCount, page, pageHref, returnTo }: {
  items: QueueResultItem[];
  totalCount: number;
  page: number;
  pageHref: (page: number) => string;
  returnTo: string;
}) {
  const detailHref = (id: string) => `/operador/solicitacoes/${id}?queue_return=${encodeURIComponent(returnTo)}`;
  return <>
    <ListPagination page={page} count={totalCount} pageSize={QUEUE_PAGE_SIZE} href={pageHref} label="Paginação da fila" />
    <div className="queue-mobile-list">
      {items.map((item) => <article key={item.id} className={`queue-mobile-card${item.inStore ? " is-priority" : ""}`}>
        <div className="queue-mobile-card-head"><Link href={detailHref(item.id)} className="row-title">{item.customerName}</Link><strong>{item.amount}</strong></div>
        <p className="queue-mobile-store"><Store size={13} /> {item.storeName} <span>· {item.protocol}</span></p>
        <div className="queue-mobile-meta"><ApplicationStatus status={item.status} /><span className={`wait-time${item.inStore || item.late ? " urgent" : ""}`}><Clock3 size={12} /> {item.waiting}{item.late ? " · fora da meta" : ""}</span><SlaBar item={item} /></div>
        <p className="queue-mobile-description">{item.description} · {item.installments}</p>
        <RowLabels item={item} />
        <Link href={detailHref(item.id)} className="button-primary queue-mobile-action">{item.status === "submitted" ? "Analisar solicitação" : "Abrir solicitação"}<ArrowRight size={14} /></Link>
      </article>)}
    </div>
    <div className="queue-desktop-table">
      <table className="data-table min-w-[860px]">
        <thead><tr><th>Cliente / protocolo</th><th>Loja</th><th>Proposta</th><th>Status</th><th>Espera</th><th><span className="screen-reader-only">Ações</span></th></tr></thead>
        <tbody>{items.map((item) => <tr key={item.id} className={item.inStore ? "is-priority" : ""}>
          <td><Link href={detailHref(item.id)} className="row-title">{item.customerName}</Link><small>{item.protocol}<RowLabels item={item} /></small></td>
          <td className="text-muted">{item.storeName}</td>
          <td><strong className="block">{item.amount}</strong><small>{item.description} · {item.installments}</small></td>
          <td><ApplicationStatus status={item.status} /></td>
          <td><span className={`wait-time${item.inStore || item.late ? " urgent" : ""}`}><Clock3 size={12} /> {item.waiting}{item.late ? " · fora da meta" : ""}</span><SlaBar item={item} /></td>
          <td className="text-right"><Link href={detailHref(item.id)} className={item.status === "submitted" ? "button-primary !min-h-8 !px-3" : "table-link"}>{item.status === "submitted" ? "Analisar" : "Abrir"}</Link></td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
