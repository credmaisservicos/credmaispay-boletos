import { PageHeader } from "@/components/chronicle/page-header";
import { Megaphone } from "lucide-react";
import { markAnnouncementRead } from "@/app/actions/operator-tools";
import Link from "next/link";
import "../loja-mais.css";
import "./comunicados.css";
import { EmptyGuide } from "@/components/store/empty-guide";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { markAllAnnouncementsRead } from "@/app/actions/store-announcements";
import { markNetworkNoticeRead } from "@/app/actions/network-notices";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

/** Announcements from CredCompras to this store. */
export default async function StoreAnnouncementsPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const [{ client, user }, query] = await Promise.all([requireStore(), searchParams]);
  const [{ data: items, error: itemsError }, { data: reads, error: readsError }, { data: networkNotices, error: networkError }] = await Promise.all([
    client.from("store_announcements").select("id, title, body, created_at").order("created_at", { ascending: false }).limit(50),
    client.from("store_announcement_reads").select("announcement_id").eq("user_id", user.id),
    client.rpc("unit_network_notices"),
  ]);
  const matrixNotices = (networkNotices ?? []) as { id: string; title: string; body: string; created_at: string; read_at: string | null }[];
  const read = new Set((reads ?? []).map((row) => row.announcement_id));
  const list = items ?? [], unread = list.filter((item) => !read.has(item.id)).length;
  return <div className="chronicle-page chronicle-queue announcements-module">
    <PageHeader title="Comunicados da CredCompras" description="Confira as atualizações da CredCompras e os recados da matriz."
      actions={<Link className="chronicle-button" href="/loja/notificacoes"><Megaphone size={16} aria-hidden /> Ver notificações</Link>} />
    {networkError && <ErrorNote retry>Não foi possível carregar os recados da matriz.</ErrorNote>}
    {query.erro === "recado" && <ErrorNote>Não foi possível confirmar a leitura. O recado pode ter sido arquivado pela matriz; atualize a página.</ErrorNote>}
    {matrixNotices.length > 0 && <section className="chronicle-widget" id="recados-matriz" aria-labelledby="matrix-notices-title">
      <div className="chronicle-widget-header"><h2 id="matrix-notices-title">Recados da matriz</h2>{matrixNotices.some((item) => !item.read_at) && <span className="status-pill status-pending">{matrixNotices.filter((item) => !item.read_at).length} novo(s)</span>}</div>
      <ol className="co-timeline" aria-label="Recados da matriz">{matrixNotices.map((item) => <li key={item.id} className={item.read_at ? undefined : "is-unread"}>
        <article className={`lm-post${item.read_at ? "" : " is-unread"}`}>
          <h3>{item.title}</h3>
          <p className="lm-when"><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>{item.read_at ? ` · lido em ${formatDateTime(item.read_at)}` : ""}</p>
          <p className="lm-body">{item.body}</p>
          {!item.read_at && <form action={markNetworkNoticeRead}><input type="hidden" name="id" value={item.id} /><button className="chronicle-button" type="submit">Confirmar leitura</button></form>}
        </article></li>)}</ol>
    </section>}
    {itemsError && <ErrorNote retry>Não foi possível carregar os comunicados.</ErrorNote>}
    {readsError && <ErrorNote retry>Não foi possível conferir quais comunicados foram lidos.</ErrorNote>}
    {!readsError && list.length > 0 && <div className="chronicle-widget announcement-progress"><strong>{unread ? `${unread} novo(s)` : "Tudo lido"}</strong><span className="lm-track" aria-hidden="true"><i className="om-grow" style={{ width: `${(list.length - unread) / list.length * 100}%` }} /></span><small>{list.length - unread} de {list.length} lidos</small>{unread > 0 && <ConfirmAction action={markAllAnnouncementsRead} hidden={{}} label="Marcar recentes como lidos" safe warning={`Há ${unread} comunicado(s) não lido(s) entre os ${list.length} mais recentes.`} confirmLabel={`Marcar ${unread} como lido(s)`} />}</div>}
    {!itemsError && list.length === 0 && <section className="queue-empty"><EmptyGuide title="Nenhum comunicado ainda" text="Os avisos da CredCompras aparecem aqui em linha do tempo, com marca de lido. Você também recebe uma notificação a cada novo comunicado." guide="comunicados"><Link className="chronicle-button" href="/loja/suporte">Falar com a CredCompras</Link></EmptyGuide></section>}
    {list.length > 0 && <ol className="co-timeline" aria-label="Comunicados">{list.map((item) => <li key={item.id} className={read.has(item.id) ? undefined : "is-unread"}>
      <span className="co-mark" aria-hidden>{read.has(item.id) ? <i /> : <span className="om-live" />}</span>
      <article className={`chronicle-widget lm-post${read.has(item.id) ? "" : " is-unread"}`}>
      <div className="chronicle-widget-header"><h2>{item.title}</h2>{!readsError && !read.has(item.id) && <span className="status-pill status-pending">Novo</span>}</div>
      <p className="lm-when"><time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time></p>
      <p className="lm-body">{item.body}</p>
      {!readsError && !read.has(item.id) && <form action={markAnnouncementRead}><input type="hidden" name="id" value={item.id} /><button className="chronicle-button" type="submit">Marcar como lido</button></form>}
    </article></li>)}</ol>}
  </div>;
}
