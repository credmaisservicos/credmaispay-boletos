import Link from "next/link";
import { Files, LockKeyhole, ShieldCheck } from "lucide-react";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import type { RetentionSnapshot } from "@/lib/retention/types";
import { DocumentRetentionControls } from "@/components/operator/document-retention-controls";
import { ErrorNote } from "@/components/ui";
import { SettingsPageHeading } from "../settings-page-heading";

export default async function SettingsPage() {
  const settings = await readPrivatePlatformSettings("privacy");
  const retentionYears = settings.lgpd_retention_years;
  const { client } = await requireOperatorPermission("admin");
  const preview = await isPreviewMode();
  const { data, error } = preview ? { data: { policy: { attachment_days: null, document_days: null, expired_approval_days: null, rejected_days: null, automatic_enabled: false, version: 1 }, eligible_count: 0, items: [], jobs: [] }, error: null }
    : await client.rpc("document_retention_preview");

  return <>
    <SettingsPageHeading section="documentos" />
    <div className="settings-section-body">
      <section className="detail-card is-wide">
        <div className="form-panel-heading"><span className="form-step"><Files size={15} aria-hidden="true" /></span><div><h2>Retenção dos documentos</h2><p>Consulta das regras em uso na plataforma.</p></div></div>
        <p><strong>Remoção por lote aprovado:</strong> os prazos começam sem definição. Somente um administrador configura a política, revisa os arquivos elegíveis e autoriza um lote com motivo. A seleção automática permanece desligada.</p>
        <p><strong>Proteções:</strong> casos ativos, dívida, contrato pendente, contestação e pedido LGPD aberto impedem a remoção. Vendas encerradas respeitam o piso LGPD de {retentionYears} ano(s), contado da última atividade ou encerramento. Contratos assinados e recibos são preservados.</p>
        <p><strong>Histórico:</strong> a remoção é confirmada no Storage e registrada na auditoria. Conversas, nomes dos arquivos e versões continuam no histórico, com indicação de arquivo removido.</p>
      </section>
      {preview && <div className="info-banner" role="status">Prévia somente para consulta. Nenhuma política ou remoção pode ser salva aqui.</div>}
      {error || !data ? <ErrorNote retry>Não foi possível carregar a política e a prévia de retenção. Nenhuma remoção foi autorizada.</ErrorNote> : <DocumentRetentionControls snapshot={data as RetentionSnapshot} />}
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
