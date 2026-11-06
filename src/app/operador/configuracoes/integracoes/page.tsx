import "server-only";
import Link from "next/link";
import { BrainCircuit, Building2, Mail, MessageCircle, Search } from "lucide-react";
import { AI_REVIEW_FALLBACK_MODEL, AI_REVIEW_MODEL } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/credmaispay";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperatorPermission } from "@/lib/operator/context";
import { getEvolutionConfig } from "@/lib/whatsapp/evolution";
import { SettingsPageHeading } from "../settings-page-heading";

export default async function IntegrationsSettingsPage() {
  await requireOperatorPermission("admin");

  const bank = getBankConfig();
  const aiConfigured = [AI_REVIEW_MODEL, AI_REVIEW_FALLBACK_MODEL].some((model) =>
    Boolean(model && (model.startsWith("gpt-") ? process.env.OPENAI_API_KEY : process.env.ANTHROPIC_API_KEY)),
  );
  const integrations = [
    {
      id: "banco", title: "Banco CredMaisPay", icon: Building2, configured: Boolean(bank),
      description: "Cobranças Pix e repasses usam a configuração bancária do servidor.",
      detail: "A emissão de boleto pela API ainda não está confirmada. O operador continua registrando o boleto manualmente.",
      environment: bank ? (bank.environment === "production" ? "Produção" : "Sandbox") : null,
      links: [{ href: "/operador/saude", label: "Ver rotinas de cobrança e repasse" }],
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
      links: [{ href: "/operador/mensagens", label: "Editar mensagens ao cliente" }],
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
      Este painel confere apenas a configuração disponível no servidor. A conexão com os serviços não foi verificada aqui.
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
          <span className="status-pill status-review">Conexão não verificada</span>
          {environment && <span className="status-pill status-info">{environment}</span>}
        </div>
        <p>{detail}</p>
        <div className="inline-actions">
          {links.map(({ href, label }) => <Link key={href} href={href} className="button-secondary" prefetch={false}>{label}</Link>)}
        </div>
      </section>)}
    </div>
  </>;
}
