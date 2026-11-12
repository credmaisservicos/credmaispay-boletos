import "./suporte.css";
import { SupportInbox } from "@/components/support";
import { requireStore } from "@/lib/store/context";

// Reachable while the store is blocked for an overdue fee, so it can still talk to CredMaisPay.
export default async function StoreSupportPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; solicitacao?: string; q?: string; pagina?: string }> }) {
  const { client, user, storeId } = await requireStore(true);
  const params = await searchParams;
  const applicationId = params.solicitacao && /^[0-9a-f-]{36}$/i.test(params.solicitacao) ? params.solicitacao : undefined;
  return <div className="ls-support"><SupportInbox client={client} area="store" userId={user.id} ownerStoreId={storeId} filter={params.filtro} error={params.erro} applicationId={applicationId} search={params.q} page={params.pagina} /></div>;
}
