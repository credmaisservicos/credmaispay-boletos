import { SupportThread } from "@/components/support";
import { SupportInbox } from "@/components/support-inbox";
import { requireOperator } from "@/lib/operator/context";
import "@/components/support-center.css";

export default async function OperatorSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const [{ client, user }, { id }, query] = await Promise.all([requireOperator(), params, searchParams]);
  return <div className="page-content ob-page support-center support-split">
    <aside aria-label="Fila de chamados">
      <SupportInbox client={client} area="operator" userId={user.id} selectedId={id} query={new URLSearchParams(query.retorno)} />
    </aside>
    <SupportThread client={client} area="operator" id={id} query={query} userId={user.id} />
  </div>;
}
