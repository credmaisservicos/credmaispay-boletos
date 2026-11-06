import Link from "next/link";
import { Files, LockKeyhole, ShieldCheck } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { SettingsPageHeading } from "../settings-page-heading";

export default async function SettingsPage() {
  const { client: sessionClient } = await requireOperatorPermission("admin");
  // This restricted column has no authenticated SELECT grant; authorize before using the server client.
  const client = await isPreviewMode() ? sessionClient : createSupabaseAdminClient();
  if (!client) throw new Error("Não foi possível carregar as regras de privacidade.");
  const { data: settings, error: loadError } = await client.from("platform_settings")
    .select("lgpd_retention_years").eq("singleton", true).maybeSingle();
  if (loadError || !settings) throw new Error("Não foi possível carregar as regras de privacidade.");
  const retentionYears = settings.lgpd_retention_years;

  return <>
    <SettingsPageHeading section="documentos" />
    <div className="settings-section-body">
      <section className="detail-card is-wide">
        <div className="form-panel-heading"><span className="form-step"><Files size={15} aria-hidden="true" /></span><div><h2>Retenção dos documentos</h2><p>Consulta das regras em uso na plataforma.</p></div></div>
        <p><strong>Propostas recusadas ou canceladas:</strong> os documentos são excluídos automaticamente após 90 dias da última alteração da proposta. A rotina de notificações registra a exclusão na auditoria e remove os arquivos; se a remoção falhar, tenta novamente nas próximas execuções.</p>
        <p><strong>Propostas aprovadas e vendas ativas:</strong> os documentos são mantidos. O prazo de exclusão de documentos de propostas aprovadas ou vendas encerradas ainda não foi definido.</p>
        <p><strong>Anexos enviados pelo cliente no app:</strong> o prazo de retenção dos anexos registrados nos pedidos ainda não foi definido. A limpeza atual remove apenas arquivos não vinculados a um pedido.</p>
      </section>
      <section className="detail-card is-wide">
        <div className="form-panel-heading"><span className="form-step"><LockKeyhole size={15} aria-hidden="true" /></span><div><h2>Acesso aos documentos de crédito</h2><p>Arquivos privados, com acesso autorizado e registrado.</p></div></div>
        <p>O sistema confere a sessão, o papel e o acesso à proposta antes de abrir um documento. Cada abertura é registrada na auditoria e usa um link assinado válido por 60 segundos.</p>
      </section>
      <section className="detail-card is-wide">
        <div className="form-panel-heading"><span className="form-step"><ShieldCheck size={15} aria-hidden="true" /></span><div><h2>Anonimização de dados pessoais</h2><p>{retentionYears == null ? "Prazo não informado nesta visualização." : `Prazo configurado: ${retentionYears} ${retentionYears === 1 ? "ano" : "anos"}.`}</p></div></div>
        <p>Quando o cliente tem vendas, a anonimização considera esse prazo desde a venda mais recente ou o último pagamento, o que ocorrer depois. Parcelas ou acordos em aberto e propostas enviadas, em análise ou aprovadas ainda sem venda também impedem a anonimização.</p>
        <p>A anonimização é solicitada por um administrador na área de LGPD. Ela remove dados pessoais e contatos, preserva o CPF e os registros financeiros e não exclui automaticamente os documentos.</p>
        <div className="settings-error-actions">
          <Link className="button-secondary" href="/operador/lgpd">Pedidos do titular (LGPD)</Link>
          <Link className="button-secondary" href="/operador/saude">Saúde da plataforma</Link>
        </div>
      </section>
    </div>
  </>;
}
