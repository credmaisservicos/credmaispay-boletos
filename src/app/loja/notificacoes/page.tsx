import "./notificacoes.css";
import Link from "next/link";
import { NotificationList } from "@/components/notification-list";
import { requireStore } from "@/lib/store/context";

export default async function StoreNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tipo?: string; atualizadas?: string; erro?: string; pagina?: string }> }) {
  const { client } = await requireStore(true);
  const params = await searchParams;
  return <div className="ls-notif">
    <NotificationList client={client} area="store" onlyUnread={params.filtro === "nao-lidas"} archived={params.filtro === "arquivadas"} updated={params.atualizadas === "1"} failed={Boolean(params.erro)} page={params.pagina} type={params.tipo} groupByDay />
    <footer className="chronicle-page ls-notif-help"><Link className="chronicle-button" href="/loja/tutorial/notificacoes">Como funcionam os avisos</Link></footer>
  </div>;
}
