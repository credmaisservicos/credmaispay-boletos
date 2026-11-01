import { NotificationList } from "@/components/notification-list";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorNotificationsPage() {
  const { client } = await requireOperator();
  return <NotificationList client={client} area="operator" />;
}
