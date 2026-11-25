import "@/components/support-center.css";
import { SupportThread } from "@/components/support";
import { SupportInbox } from "@/components/support-inbox";
import { requireStoreCan } from "@/lib/store/context";
import { supportListQuery } from "@/lib/support-form-state";
import { storeCan } from "@/lib/store/permissions";

export default async function StoreSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const [{ client, user, storeId, membership }, { id }, query] = await Promise.all([requireStoreCan("suporte_ler", true), params, searchParams]);
  const returnFilters = supportListQuery(typeof query.retorno === "string" ? query.retorno : "", false);
  return <div className="page-content ob-page support-center support-split">
    <aside aria-label="Chamados da unidade">
      <SupportInbox client={client} area="store" userId={user.id} storeId={storeId} selectedId={id} query={new URLSearchParams(returnFilters)} />
    </aside>
    <SupportThread client={client} area="store" id={id} query={query} userId={user.id} financial={storeCan(membership, "financeiro")} />
  </div>;
}
