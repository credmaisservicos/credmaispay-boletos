import { AdminReplyDraftGuard } from "./operator-service-controls";
import { loadRequestsView } from "./requests-view";
import { RequestsHeader } from "./requests-header";
import { RequestsList } from "./requests-list";

export default async function CustomerRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    loja?: string;
    abrir?: string;
    pedido?: string;
    eventos?: string;
    filtro?: string;
    respondido?: string;
    erro?: string;
    atualizado?: string;
    lote?: string;
    falhas?: string;
    sem_aviso?: string;
    equipe?: string;
    nota?: string;
    anexo?: string;
  }>;
}) {
  const view = await loadRequestsView({
    searchParams,
  });
  const { detail } = view;
  return (
    <>
      <RequestsHeader view={view} />
      <RequestsList view={view} />
      <AdminReplyDraftGuard />
      {detail}
    </>
  );
}
