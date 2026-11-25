import "../suporte.css";
import { SupportInbox, SupportThread } from "@/components/support";
import { requireStore } from "@/lib/store/context";
import { supportListQuery } from "@/lib/support-form-state";

export default async function StoreSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aberto?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string }>;
}) {
  const { client, user, storeId } = await requireStore(true);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const returnFilters = new URLSearchParams(supportListQuery(typeof query.retorno === "string" ? query.retorno : "", false));
  // Conversation type: list on the left (desktop), thread on the right; on phones only the thread.
  return <div className="ls-support ls-support-split">
    <aside className="ls-support-list" aria-label="Seus chamados"><SupportInbox client={client} area="store" userId={user.id} ownerStoreId={storeId} compact filter={returnFilters.get("filtro") ?? undefined} search={returnFilters.get("q") ?? undefined} page={returnFilters.get("pagina") ?? undefined} applicationId={returnFilters.get("solicitacao") ?? undefined} /></aside>
    <div className="ls-support-conv"><SupportThread client={client} area="store" id={id} query={query} userId={user.id} /></div>
  </div>;
}
