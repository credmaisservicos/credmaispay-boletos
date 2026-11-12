import Link from "next/link";
import { BookOpen } from "lucide-react";
import { NOTIFICATION_TYPES } from "@/lib/ui/notifications";

const TYPE_HINTS: Record<string, string> = {
  credito: "Envio, aprovação, recusa e pedidos de informação",
  financeiro: "Antecipações, pagamentos, mensalidade e acordos",
  vendas: "Venda concluída, cancelada ou com pedido de cancelamento",
  atendimento: "Mensagens, chamados e avaliações de clientes",
  gestao: "Comunicados, materiais, tarefas e ações sensíveis",
};

/** Store inbox side card: one shortcut per notice type, keeping the current folder. Styles in loja/notificacoes. */
export function NotificationTypesCard({ active, folder }: { active?: string; folder?: string }) {
  const base = folder === "nao-lidas" || folder === "arquivadas" ? `filtro=${folder}` : "";
  const href = (type?: string) => { const search = [base, type ? `tipo=${type}` : ""].filter(Boolean).join("&"); return `/loja/notificacoes${search ? `?${search}` : ""}`; };
  return <section className="ob-card">
    <div className="ob-head"><div><h2><span className="om-live" aria-hidden /> Tipos de aviso</h2><p>Toque para ver só um tipo.</p></div></div>
    <ul className="ls-notif-types">{NOTIFICATION_TYPES.map((item) => <li key={item.key}><Link href={href(item.key)} aria-current={active === item.key ? "true" : undefined}><strong>{item.label}</strong><small>{TYPE_HINTS[item.key] ?? ""}</small></Link></li>)}</ul>
    <div className="ob-acts"><Link className="ob-chip" href="/loja/tutorial/notificacoes"><BookOpen size={14} aria-hidden /> Guia: notificações</Link>{active && <Link className="ob-chip" href={href()}>Todos os tipos</Link>}</div>
  </section>;
}
