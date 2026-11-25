import "@/components/support-center.css";
import { SupportAssistant } from "@/components/support-assistant";
import { supportAiConfigured } from "@/lib/ai/credit-review";
import { SupportInbox } from "@/components/support-inbox";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

export default async function StoreSupportPage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const [{ client, user, storeId, storeName, membership }, query] = await Promise.all([requireStore(true), searchParams]);
  return <div className="page-content ob-page support-center">
    <SupportInbox client={client} area="store" userId={user.id} storeId={storeId} storeName={storeName}
      financial={storeCan(membership, "financeiro")} query={new URLSearchParams(query)}
      assistant={<SupportAssistant key={user.id + ":" + storeId} unit={storeId} storeName={storeName} configured={supportAiConfigured()} />} />
  </div>;
}
