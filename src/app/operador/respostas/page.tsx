import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { requireOperator } from "@/lib/operator/context";
import { REPLY_FIELDS } from "@/lib/operator/system-module";
import { ReplyLibrary } from "./reply-library";
import "./respostas.css";

/** Saved replies used in the application chat, customer requests and store support. */
export default async function ReplyTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; excluido?: string; duplicada?: string; erro?: string }> }) {
  const { client } = await requireOperator();
  const params = await searchParams;
  const { data, error } = await client.from("reply_templates").select("id, title, body").order("title").limit(200);
  const replies = data ?? [];
  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Respostas prontas</h1></div>
      <div className="rsp-count"><strong className="ob-big"><CountUp value={replies.length} /></strong><span className="ob-label">resposta(s) para a equipe</span></div></header>
    <p className="ob-quiet">Textos que você usa sempre. Aparecem num seletor na conversa da solicitação, no atendimento ao cliente e no suporte das lojas. Use {REPLY_FIELDS.join(", ")}: são preenchidos ao inserir.</p>
    {params.salvo && <div className="info-banner" role="status">Resposta salva.</div>}
    {params.duplicada && <div className="info-banner" role="status">Resposta duplicada. Procure por “Cópia de” para editar o texto.</div>}
    {params.excluido && <div className="info-banner" role="status">Resposta excluída.</div>}
    {(params.erro === "excluir" || params.erro === "duplicar") && <ErrorNote>{params.erro === "excluir" ? "Não foi possível excluir esta resposta." : "Não foi possível duplicar esta resposta."} Atualize a página e tente de novo.</ErrorNote>}
    {params.erro && params.erro !== "excluir" && params.erro !== "duplicar" && <ErrorNote>Não foi possível salvar. Use um título de 2 a 80 caracteres e um texto de 2 a 2000.</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar as respostas prontas.</ErrorNote>}
    <ReplyLibrary replies={replies} />
  </div>;
}
