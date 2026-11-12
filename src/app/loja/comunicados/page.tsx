import { Megaphone } from "lucide-react";
import { markAnnouncementRead } from "@/app/actions/operator-tools";
import Link from "next/link";
import "../loja-mais.css";
import { markAllAnnouncementsRead } from "@/app/actions/store-announcements";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

/** Announcements from CredMaisPay to this store. */
export default async function StoreAnnouncementsPage() {
  const { client, user } = await requireStore();
  const [{ data: items }, { data: reads }] = await Promise.all([
    client.from("store_announcements").select("id, title, body, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
  ]);
  const read = new Set((reads ?? []).map((row) => row.announcement_id));
  const list = items ?? [], unread = list.filter((item) => !read.has(item.id)).length;
  return <div className="page-content ob-page lm-page">
    <header className="ob-hello"><div><p>Mais</p><h1>Comunicados da CredMaisPay</h1></div>{unread > 0 && <form action={markAllAnnouncementsRead} className="ob-acts"><button className="ob-btn is-dark" type="submit">Marcar todos como lidos</button></form>}</header>
    <p className="lm-intro">Avisos sobre taxas, horários, campanhas e mudanças no crediário.</p>
    {list.length > 0 && <div className="lm-readbar"><strong>{unread ? `${unread} novo(s)` : "Tudo lido"}</strong><span className="lm-track" aria-hidden="true"><i className="om-grow" style={{ width: `${(list.length - unread) / list.length * 100}%` }} /></span><small>{list.length - unread} de {list.length} lidos</small></div>}
    {list.length === 0 && <div className="empty-state"><Megaphone size={20} /><p>Nenhum comunicado ainda. Os avisos da CredMaisPay aparecem aqui, com marca de lido.</p><Link className="button-secondary mt-3" href="/loja/suporte">Falar com a CredMaisPay</Link></div>}
    <div className="lm-feed om-stagger">{list.map((item) => <article key={item.id} className={`ob-card lm-post${read.has(item.id) ? "" : " is-unread"}`}>
      <div className="ob-head"><h2>{item.title}</h2>{!read.has(item.id) && <span className="status-pill status-pending">Novo</span>}</div>
      <p className="lm-when">{formatDateTime(item.created_at)}</p>
      <p className="lm-body">{item.body}</p>
      {!read.has(item.id) && <form action={markAnnouncementRead}><input type="hidden" name="id" value={item.id} /><button className="ob-chip is-on" type="submit">Marcar como lido</button></form>}
    </article>)}</div>
  </div>;
}
