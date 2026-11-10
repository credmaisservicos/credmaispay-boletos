import { SupportThread } from "@/components/support";
import { requireOperator } from "@/lib/operator/context";

export default async function OperatorSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aberto?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string }>;
}) {
  const { client, user } = await requireOperator();
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <SupportThread client={client} area="operator" id={id} query={query} userId={user.id} />;
}
