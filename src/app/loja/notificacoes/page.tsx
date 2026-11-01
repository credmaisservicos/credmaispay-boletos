import { NotificationList } from "@/components/notification-list";
import { requireStore } from "@/lib/store/context";

export default async function StoreNotificationsPage() {
  const { client } = await requireStore(true);
  return <NotificationList client={client} area="store" />;
}
