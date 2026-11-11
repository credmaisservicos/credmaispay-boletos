import { SupportInbox } from "@/components/support";
import { ServiceOverview } from "@/components/operator/service-overview";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorSupportPage({ searchParams }: { searchParams: Promise<{ filtro?: string; erro?: string; solicitacao?: string; q?: string; pagina?: string; loja?: string }> }) {
  const { client, user } = await requireOperator();
  const params = await searchParams;
  const applicationId = params.solicitacao && /^[0-9a-f-]{36}$/i.test(params.solicitacao) ? params.solicitacao : undefined;
  const { data: stores } = await client.from("stores").select("id, name").order("name").limit(500);
  return <SupportInbox client={client} area="operator" userId={user.id} filter={params.filtro} error={params.erro} applicationId={applicationId} stores={stores ?? []} search={params.q} page={params.pagina} storeId={params.loja} summary={<ServiceOverview client={client} source="store" />} />;
}
