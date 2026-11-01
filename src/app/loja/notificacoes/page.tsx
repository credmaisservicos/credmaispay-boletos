import { NotificationList } from "@/components/notification-list";
import { requireStore } from "@/lib/store/context";

export default async function StoreNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string }> }) {
  const { client } = await requireStore(true);
  return <NotificationList client={client} area="store" onlyUnread={(await searchParams).filtro === "nao-lidas"} />;
}
