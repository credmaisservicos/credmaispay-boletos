import { SupportThread } from "@/components/support";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string>>;
}) {
  const [{ client, user }, { id }, query] = await Promise.all([requireOperator(), params, searchParams]);
  return <main className="support-detail-page">
    <div className="screen-head"><div className="titles"><h1>Suporte às lojas</h1><p className="lede">Conversa, histórico e ações do chamado em um só lugar.</p></div></div>
    <section className="drawer open" role="dialog" aria-modal="true" aria-label="Chamado de suporte"><div className="drawer-head"><div><h2>Chamado de suporte</h2><p>Conversa com a loja e ações do atendimento</p></div></div><div className="drawer-body"><div className="d-section"><SupportThread client={client} area="operator" id={id} query={query} userId={user.id} /></div></div></section>
  </main>;
}
