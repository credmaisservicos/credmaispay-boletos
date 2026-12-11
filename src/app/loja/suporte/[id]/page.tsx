import "@/components/support-center.css";
import { SupportThread } from "@/components/support";
import Link from "next/link";
import { Mail } from "lucide-react";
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
  return <div className="chronicle-page chronicle-queue store-list-page support-center store-support support-split">
    <aside aria-label="Chamados da unidade">
      <Link className="store-support-folder" href={"/loja/suporte?" + returnFilters}><Mail size={16} aria-hidden /> Chamados da unidade</Link>
      <SupportInbox client={client} area="store" userId={user.id} storeId={storeId} selectedId={id} query={new URLSearchParams(returnFilters)} />
    </aside>
    <SupportThread client={client} area="store" id={id} query={query} userId={user.id} financial={storeCan(membership, "financeiro")} canWrite={storeCan(membership, "suporte_editar")} />
  </div>;
}
