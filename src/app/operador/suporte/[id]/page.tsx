import { SupportThread } from "@/components/support";
import { requireOperator } from "@/lib/operator/context";
import { AdminScreen } from "@/components/operator/admin-ui";
import "./operator-support-detail.css";

export default async function OperatorSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const [{ client, user }, { id }, query] = await Promise.all([requireOperator(), params, searchParams]);
  return <AdminScreen>
    <div className="screen-head"><div className="titles"><h1>Suporte às lojas</h1><p className="lede">Conversa, histórico e ações do chamado em um só lugar.</p></div></div>
    <div className="osp-page card">
      <SupportThread client={client} area="operator" id={id} query={query} userId={user.id} />
    </div>
  </AdminScreen>;
}
