import "./notificacoes.css";
import { NotificationList } from "@/components/notification-list";
import { NotificationTypesCard } from "@/components/store/notification-types-card";
import { requireStore } from "@/lib/store/context";

export default async function StoreNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tipo?: string; atualizadas?: string; erro?: string; pagina?: string }> }) {
  const { client } = await requireStore(true);
  const params = await searchParams;
  return <div className="ls-notif">
    <NotificationList client={client} area="store" onlyUnread={params.filtro === "nao-lidas"} archived={params.filtro === "arquivadas"} updated={params.atualizadas === "1"} failed={Boolean(params.erro)} page={params.pagina} type={params.tipo} groupByDay />
    <aside className="ls-notif-side" aria-label="Tipos de aviso"><NotificationTypesCard active={params.tipo} folder={params.filtro} /></aside>
  </div>;
}
