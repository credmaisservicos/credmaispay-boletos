import "server-only";
import Link from "next/link";
import { Suspense } from "react";
import { BrainCircuit, Building2, Mail, MessageCircle, Search } from "lucide-react";
import { AI_REVIEW_FALLBACK_MODEL, AI_REVIEW_MODEL } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperatorPermission } from "@/lib/operator/context";
import { getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";
import { SettingsPageHeading } from "../settings-page-heading";

async function WhatsAppConnectionStatus() {
  const config = getEvolutionConfig();
  if (!config) return null;
  const state = await getConnectionState(config).catch(() => "unknown");
  const connected = state === "open";
  return <span className={`status-pill ${connected ? "status-approved" : "status-pending"}`}>{connected ? "WhatsApp conectado" : state === "close" || state === "connecting" ? "Conecte o número pelo QR code" : "Conexão indisponível para consulta"}</span>;
}

export default async function IntegrationsSettingsPage() {
  await requireOperatorPermission("admin");

  const bank = getBankConfig();
  const aiConfigured = [AI_REVIEW_MODEL, AI_REVIEW_FALLBACK_MODEL].some((model) =>
    Boolean(model && (model.startsWith("gpt-") ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY)),
  );
  const integrations = [
    {
      id: "banco", title: "Asaas", icon: Building2, configured: Boolean(bank),
      description: "Boletos, Pix, recebimentos e antecipações às lojas usam somente o Asaas.",
      detail: bank ? "Integração configurada. A emissão e as antecipações exigem conta habilitada e webhook de recebimentos e transferências validado." : "Aguardando conta aprovada, chave, token de webhook e ativação do Asaas no servidor. Nenhuma cobrança ou transferência é simulada.",
      environment: bank ? (bank.environment === "production" ? "Produção" : "Sandbox") : null,
      links: [{ href: "/operador/saude", label: "Ver rotinas de cobrança e antecipação" }],
    },
    {
      id: "bureau", title: "Consultas de crédito", icon: Search, configured: bureauConfigured(),
      description: "Consultas ao bureau ecredpro, com catálogo e preços próprios.",
      detail: "Cada consulta exige confirmação de finalidade. Resultados do bureau nunca são enviados à IA.",
      links: [
        { href: "/operador/configuracoes/consultas", label: "Configurar consultas e preços" },
        { href: "/operador/consultas", label: "Abrir consultas de crédito" },
      ],
    },
    {
      id: "email", title: "E-mail", icon: Mail,
      configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL),
      description: "O envio pela Resend depende de credencial e remetente definidos no servidor.",
      detail: "A configuração presente não confirma a validação do remetente nem a entrega das mensagens.",
      links: [{ href: "/operador/mensagens", label: "Editar mensagens ao cliente" }, { href: "/operador/entregas", label: "Conferir entregas e falhas" }],
    },
    {
      id: "whatsapp", title: "WhatsApp", icon: MessageCircle, configured: Boolean(getEvolutionConfig()),
      description: "Avisos e lembretes enviados pela instância da CredMaisPay na Evolution API.",
      detail: "O número precisa estar conectado. Abra o gerenciamento para conferir a conexão e os destinatários dos avisos.",
      links: [{ href: "/operador/whatsapp", label: "Gerenciar WhatsApp" }],
    },
    {
      id: "ia", title: "Parecer de IA", icon: BrainCircuit, configured: aiConfigured,
      description: "O parecer usa os modelos e as credenciais definidos no servidor.",
      detail: "O parecer é apenas uma sugestão: não recusa nem bloqueia propostas. A aprovação automática de casos fáceis tem configuração própria.",
      links: [
        { href: "/operador/configuracoes/aprovacao-automatica", label: "Ver aprovação automática" },
        { href: "/operador/saude", label: "Ver rotina de análise" },
      ],
    },
  ];

  return <>
    <SettingsPageHeading section="integracoes" />
    <div className="info-banner">
      O painel mostra a configuração disponível no servidor e consulta a conexão do WhatsApp. Os demais serviços precisam de conferência própria; configuração presente não comprova entrega nem operação bancária.
      Para alterar credenciais, solicite o ajuste à equipe técnica.
    </div>
    <div className="settings-section-body">
      {integrations.map(({ id, title, icon: Icon, configured, description, detail, environment, links }) => <section key={id} className="detail-card" aria-labelledby={`integration-${id}`}>
        <div className="form-panel-heading">
          <span className="form-step"><Icon size={15} aria-hidden="true" /></span>
          <div><h2 id={`integration-${id}`}>{title}</h2><p>{description}</p></div>
        </div>
        <div className="inline-actions mb-3">
          <span className={`status-pill ${configured ? "status-approved" : "status-pending"}`}>{configured ? "Configuração presente" : "Configuração pendente"}</span>
          {id === "whatsapp" ? <Suspense fallback={<span className="status-pill status-review">Consultando conexão…</span>}><WhatsAppConnectionStatus /></Suspense> : <span className="status-pill status-review">Conexão não verificada</span>}
          {environment && <span className="status-pill status-info">{environment}</span>}
          {id === "banco" && bank?.environment === "sandbox" && <span className="status-pill status-pending">Sandbox: boletos e antecipações não são reais</span>}
        </div>
        <p>{detail}</p>
        <div className="inline-actions">
          {links.map(({ href, label }) => <Link key={href} href={href} className="button-secondary" prefetch={false}>{label}</Link>)}
        </div>
      </section>)}
    </div>
  </>;
}
