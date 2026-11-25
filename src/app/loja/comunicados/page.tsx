import { Megaphone } from "lucide-react";
import { markAnnouncementRead } from "@/app/actions/operator-tools";
import Link from "next/link";
import "../loja-mais.css";
import "./comunicados.css";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { markAllAnnouncementsRead } from "@/app/actions/store-announcements";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

/** Announcements from CredMaisPay to this store. */
export default async function StoreAnnouncementsPage() {
  const { client, user } = await requireStore();
  const [{ data: items, error: itemsError }, { data: reads, error: readsError }] = await Promise.all([
    client.from("store_announcements").select("id, title, body, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
  ]);
  const read = new Set((reads ?? []).map((row) => row.announcement_id));
  const list = items ?? [], unread = list.filter((item) => !read.has(item.id)).length;
  return <div className="page-content ob-page lm-page">
    <header className="ob-hello om-rise"><div><p>Avisos · CredMaisPay</p><h1>Comunicados da CredMaisPay</h1><p>Taxas, horários, campanhas e mudanças no crediário, do mais recente para o mais antigo.</p></div></header>
    {itemsError && <ErrorNote retry>Não foi possível carregar os comunicados.</ErrorNote>}
    {readsError && <ErrorNote retry>Não foi possível conferir quais comunicados foram lidos.</ErrorNote>}
    {!readsError && list.length > 0 && <div className="lm-readbar om-rise"><strong>{unread ? `${unread} novo(s)` : "Tudo lido"}</strong><span className="lm-track" aria-hidden="true"><i className="om-grow" style={{ width: `${(list.length - unread) / list.length * 100}%` }} /></span><small>{list.length - unread} de {list.length} lidos</small>{unread > 0 && <ConfirmAction action={markAllAnnouncementsRead} hidden={{}} label="Marcar recentes como lidos" warning={`Há ${unread} comunicado(s) não lido(s) entre os ${list.length} mais recentes.`} confirmLabel={`Marcar ${unread} como lido(s)`} />}</div>}
    {!itemsError && list.length === 0 && <section className="ob-card"><EmptyGuide title="Nenhum comunicado ainda" text="Os avisos da CredMaisPay aparecem aqui em linha do tempo, com marca de lido. Você também recebe uma notificação a cada novo comunicado." guide="comunicados"><Link className="ob-btn" href="/loja/notificacoes"><Megaphone size={14} aria-hidden /> Ver notificações</Link><Link className="ob-btn" href="/loja/suporte">Falar com a CredMaisPay</Link></EmptyGuide></section>}
    {list.length > 0 && <ol className="co-timeline om-stagger" aria-label="Comunicados">{list.map((item) => <li key={item.id} className={read.has(item.id) ? undefined : "is-unread"}>
      <span className="co-mark" aria-hidden>{read.has(item.id) ? <i /> : <span className="om-live" />}</span>
      <article className={`ob-card lm-post${read.has(item.id) ? "" : " is-unread"}`}>
      <div className="ob-head"><h2>{item.title}</h2>{!readsError && !read.has(item.id) && <span className="status-pill status-pending">Novo</span>}</div>
      <p className="lm-when"><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></p>
      <p className="lm-body">{item.body}</p>
      {!readsError && !read.has(item.id) && <form action={markAnnouncementRead}><input type="hidden" name="id" value={item.id} /><button className="ob-chip is-on" type="submit">Marcar como lido</button></form>}
    </article></li>)}</ol>}
  </div>;
}
