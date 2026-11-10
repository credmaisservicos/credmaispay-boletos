import { SupportThread } from "@/components/support";
import { requireStore } from "@/lib/store/context";

export default async function StoreSupportTicketPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aberto?: string; enviado?: string; fechado?: string; erro?: string; mensagens?: string; retorno?: string }>;
}) {
  const { client, user } = await requireStore(true);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <SupportThread client={client} area="store" id={id} query={query} userId={user.id} />;
}
