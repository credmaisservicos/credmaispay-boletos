import "@/components/support-center.css";
import { SupportAssistant } from "@/components/support-assistant";
import { supportAiConfigured } from "@/lib/ai/credit-review";
import { SupportInbox } from "@/components/support-inbox";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

export default async function StoreSupportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const [{ client, user, storeId, storeName, membership }, query, preview] = await Promise.all([requireStoreCan("suporte_ler", true), searchParams, isPreviewMode()]);
  const finance = storeCan(membership, "financeiro");
  const payoutDisputes = storeCan(membership, "repasses_ler") && storeCan(membership, "suporte_editar");
  return <div className="chronicle-page chronicle-queue store-list-page support-center store-support">
    <SupportInbox client={client} area="store" userId={user.id} storeId={storeId} storeName={storeName}
      financial={finance} payoutDisputes={payoutDisputes} canWrite={storeCan(membership, "suporte_editar")} query={new URLSearchParams(query)}
      assistant={<SupportAssistant key={user.id + ":" + storeId} unit={storeId} storeName={storeName} configured={!preview && supportAiConfigured()} previewAccess={preview ? { finance, sales: storeCan(membership, "vender") } : undefined} />} />
  </div>;
}
