import "../suporte.css";
import { SupportInbox, SupportThread } from "@/components/support";
import { requireStore } from "@/lib/store/context";

export default async function StoreSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aberto?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string }>;
}) {
  const { client, user, storeId } = await requireStore(true);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  // Conversation type: list on the left (desktop), thread on the right; on phones only the thread.
  return <div className="ls-support ls-support-split">
    <aside className="ls-support-list" aria-label="Seus chamados"><SupportInbox client={client} area="store" userId={user.id} ownerStoreId={storeId} /></aside>
    <div className="ls-support-conv"><SupportThread client={client} area="store" id={id} query={query} userId={user.id} /></div>
  </div>;
}
