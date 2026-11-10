import { NotificationList } from "@/components/notification-list";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tipo?: string; atualizadas?: string; erro?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  return <NotificationList client={client} area="operator" onlyUnread={params.filtro === "nao-lidas"} archived={params.filtro === "arquivadas"} updated={params.atualizadas === "1"} failed={Boolean(params.erro)} page={params.pagina} type={params.tipo} />;
}
