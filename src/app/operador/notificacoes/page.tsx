import { OperatorNotificationInbox } from "@/components/operator/notification-inbox";
import "./notificacoes.css";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorNotificationsPage({ searchParams }: { searchParams: Promise<{ filtro?: string; tipo?: string; atualizadas?: string; erro?: string; pagina?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  return <OperatorNotificationInbox client={client} onlyUnread={params.filtro === "nao-lidas"} archived={params.filtro === "arquivadas"} updated={params.atualizadas === "1"} failed={Boolean(params.erro)} page={params.pagina} type={params.tipo} />;
}
