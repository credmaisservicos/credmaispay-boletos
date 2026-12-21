import "server-only";
import Link from "next/link";
import { Suspense } from "react";
import { AdminAlert, AdminBadge, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperatorPermission } from "@/lib/operator/context";
import { getAnyConnectionState, getEvolutionApiConfig } from "@/lib/whatsapp/evolution";
import { SettingsScreenHead } from "@/components/op/settings-proto";

async function WhatsAppState() {
  if (!getEvolutionApiConfig()) return <AdminBadge tone="warning">Credencial ausente</AdminBadge>;
  const state = await getAnyConnectionState();
  return <AdminBadge tone={state === "open" ? "success" : "warning"}>{state === "open" ? "WhatsApp conectado" : state === "close" ? "Número precisa ser conectado" : "Conexão indisponível"}</AdminBadge>;
}

export default async function IntegrationsSettingsPage() {
  await requireOperatorPermission("admin");
  const bank = getBankConfig();
  const integrations = [
    { id: "asaas", title: "Asaas", configured: Boolean(bank), environment: bank ? bank.environment === "production" ? "Produção" : "Sandbox" : null, description: "Único provedor para boletos, Pix, recebimentos e antecipações.", detail: bank ? "Conta configurada. Operação real depende de conta habilitada e webhook de recebimentos e transferências validado." : "Aguardando conta aprovada, chave, token de webhook e ativação no servidor. Nenhuma cobrança ou transferência é simulada.", links: [{ href: "/operador/saude", label: "Ver rotinas financeiras" }] },
    { id: "bureau", title: "Consultas de crédito", configured: bureauConfigured(), description: "Consultas ao bureau ecredpro com catálogo e preços próprios.", detail: "Cada consulta exige confirmação de finalidade. Resultados não são enviados à IA.", links: [{ href: "/operador/configuracoes/consultas", label: "Configurar catálogo" }, { href: "/operador/consultas", label: "Abrir consultas" }] },
    { id: "email", title: "E-mail", configured: Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL), description: "Envios pela Resend com credencial e remetente no servidor.", detail: "Credenciais presentes não comprovam validação do remetente nem entrega.", links: [{ href: "/operador/mensagens", label: "Mensagens ao cliente" }, { href: "/operador/entregas", label: "Entregas e falhas" }] },
    { id: "whatsapp", title: "WhatsApp", configured: Boolean(getEvolutionApiConfig()), description: "Avisos e lembretes pelo remetente principal e o de contingência.", detail: "A contingência é usada quando o envio principal não é confirmado como aceito.", links: [{ href: "/operador/whatsapp", label: "Gerenciar WhatsApp" }] },
    { id: "ai", title: "Parecer de IA", configured: aiReviewConfigured(), description: "Parecer produzido com modelos e credenciais definidos no servidor.", detail: "A IA apenas sugere; não recusa nem bloqueia. A aprovação automática tem regras próprias.", links: [{ href: "/operador/configuracoes/aprovacao-automatica", label: "Regras de aprovação" }, { href: "/operador/saude", label: "Saúde do sistema" }] },
  ];
  return <AdminScreen>
    <SettingsScreenHead eyebrow="Configurações" title="Integrações" description="Serviços externos ligados ao painel. Testar a conexão não envia nada para clientes nem lojas." />
    <AdminAlert tone="info">Configuração presente não confirma entrega nem operação bancária. Para alterar credenciais, solicite o ajuste à equipe técnica.</AdminAlert>
    <div className="grid-2">{integrations.map((item) => <AdminPanel className="card" key={item.id} title={item.title} description={item.description}>
      <div className="a2-integration-status"><AdminBadge tone={item.configured ? "success" : "warning"}>{item.configured ? "Configuração presente" : "Configuração pendente"}</AdminBadge>{item.environment && <AdminBadge>{item.environment}</AdminBadge>}{item.id === "asaas" && bank?.environment === "sandbox" && <AdminBadge tone="warning">Sandbox: sem operação real</AdminBadge>}{item.id === "whatsapp" ? <Suspense fallback={<AdminBadge>Consultando conexão…</AdminBadge>}><WhatsAppState /></Suspense> : <AdminBadge tone="neutral">Conexão não verificada</AdminBadge>}</div>
      <p className="a2-integration-detail">{item.detail}</p><div className="a2-link-list">{item.links.map((link) => <Link key={link.href} href={link.href} prefetch={false}>{link.label}</Link>)}</div>
    </AdminPanel>)}</div>
  </AdminScreen>;
}
