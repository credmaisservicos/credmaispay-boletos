import Link from "next/link";
import { readPrivatePlatformSettings } from "@/lib/operator/private-settings";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import type { RetentionSnapshot } from "@/lib/retention/types";
import { AdminRetentionControls } from "@/components/operator/admin-retention-controls";
import { AdminAlert, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";

export default async function DocumentPrivacySettings() {
  const [settings, { client }, preview] = await Promise.all([readPrivatePlatformSettings("privacy"), requireOperatorPermission("admin"), isPreviewMode()]);
  const retentionYears = settings.lgpd_retention_years;
  const { data, error } = preview ? { data: { policy: { attachment_days: null, document_days: null, expired_approval_days: null, rejected_days: null, automatic_enabled: false, version: 1 }, eligible_count: 0, items: [], jobs: [] }, error: null } : await client.rpc("document_retention_preview");
  return <AdminScreen>
    <AdminHeading eyebrow="Configurações" title="Privacidade e documentos" description="Revise prazos, arquivos elegíveis e autorizações de remoção." />
    <AdminPanel title="Acesso e preservação" description="Documentos privados são abertos somente após validar a sessão, o papel e o acesso à solicitação. Cada abertura é auditada e usa link assinado válido por 60 segundos.">
      <div className="a2-retention-summary"><p><strong>Remoção por lote:</strong> somente administradores configuram a política, conferem os arquivos elegíveis e autorizam lotes com justificativa. A seleção automática continua desligada.</p><p><strong>Proteções:</strong> casos ativos, dívidas, contratos pendentes, contestações e pedidos LGPD abertos impedem a remoção. Vendas encerradas respeitam o prazo mínimo LGPD de {retentionYears} ano(s). Contratos assinados e recibos são preservados.</p><p><strong>Histórico:</strong> a remoção só é marcada após confirmação no Storage. Conversas e metadados permanecem auditáveis.</p></div>
    </AdminPanel>
    {preview && <AdminAlert tone="info">Prévia somente para consulta. Nenhuma política ou remoção pode ser salva nesta demonstração.</AdminAlert>}
    {error || !data ? <AdminAlert tone="danger">Não foi possível carregar as regras e os arquivos elegíveis. Nenhuma remoção foi autorizada.</AdminAlert> : <AdminRetentionControls snapshot={data as RetentionSnapshot} />}
    <AdminPanel title="Anonimização LGPD" description={`Prazo configurado: ${retentionYears == null ? "não informado" : `${retentionYears} ${retentionYears === 1 ? "ano" : "anos"}`}.`}>
      <p>Parcelas, acordos em aberto e propostas enviadas, em análise ou aprovadas sem venda impedem a anonimização. O pedido remove dados pessoais e contatos, preserva o CPF e os registros financeiros, e não exclui documentos automaticamente.</p>
      <div className="a2-link-list"><Link href="/operador/lgpd">Pedidos do titular</Link><Link href="/operador/saude">Saúde da plataforma</Link></div>
    </AdminPanel>
  </AdminScreen>;
}
