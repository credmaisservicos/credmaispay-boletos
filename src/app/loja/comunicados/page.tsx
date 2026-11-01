import { Megaphone } from "lucide-react";
import { markAnnouncementRead } from "@/app/actions/operator-tools";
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
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Área da loja</p><h1>Comunicados da CredMaisPay</h1><p>Avisos sobre taxas, horários, campanhas e mudanças no crediário.</p></div></div>
    {(items ?? []).length === 0 && <div className="empty-state"><Megaphone size={20} /><p>Nenhum comunicado ainda.</p></div>}
    <div className="grid gap-3">{(items ?? []).map((item) => <section key={item.id} className={`detail-card ${read.has(item.id) ? "" : "announcement-unread"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2"><h2>{item.title}</h2>{!read.has(item.id) && <span className="status-pill status-pending">Novo</span>}</div>
      <p className="mt-1 text-[11px] text-muted">{formatDateTime(item.created_at)}</p>
      <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed">{item.body}</p>
      {!read.has(item.id) && <form action={markAnnouncementRead} className="mt-2"><input type="hidden" name="id" value={item.id} /><button className="button-secondary" type="submit">Marcar como lido</button></form>}
    </section>)}</div>
  </div>;
}
