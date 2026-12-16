import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperator } from "@/lib/operator/context";
import { REPLY_FIELDS } from "@/lib/operator/system-module";
import { AdminReplyLibrary } from "@/components/operator/admin-reply-library";

export default async function ReplyTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; excluido?: string; duplicada?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("reply_templates").select("id, title, body").order("title").limit(200);
  const replies = data ?? [];

  return <AdminScreen>
    <AdminHeading title="Respostas prontas" description={`Textos para conversas de solicitações, atendimento e suporte às lojas. Campos disponíveis: ${REPLY_FIELDS.join(", ")}.`} />
    {params.salvo && <AdminAlert tone="success">Resposta salva.</AdminAlert>}
    {params.duplicada && <AdminAlert tone="success">Cópia criada. Edite o novo texto na biblioteca.</AdminAlert>}
    {params.excluido && <AdminAlert tone="success">Resposta excluída.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "excluir" ? "Não foi possível excluir esta resposta." : params.erro === "duplicar" ? "Não foi possível duplicar esta resposta." : "Confira o título e o texto e tente salvar novamente."}</AdminAlert>}
    {error ? <AdminAlert tone="danger">Não foi possível carregar as respostas prontas.</AdminAlert> : <AdminPanel title="Biblioteca" description={`${replies.length} respostas disponíveis para a equipe`}>
      <AdminReplyLibrary replies={replies} />
    </AdminPanel>}
  </AdminScreen>;
}
