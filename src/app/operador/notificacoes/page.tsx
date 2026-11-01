import { NotificationList } from "@/components/notification-list";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string }> }) {
  const { client } = await requireOperator();
  return <NotificationList client={client} area="operator" onlyUnread={(await searchParams).filtro === "nao-lidas"} />;
}
