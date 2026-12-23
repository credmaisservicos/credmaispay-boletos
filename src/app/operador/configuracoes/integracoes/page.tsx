import "server-only";
import Link from "next/link";
import { AdminBadge, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";

import { aiReviewConfigured } from "@/lib/ai/credit-review";
import { getBankConfig } from "@/lib/bank/asaas";
import { bureauConfigured } from "@/lib/bureau/ecredpro";
import { requireOperatorPermission } from "@/lib/operator/context";
import { getEvolutionApiConfig } from "@/lib/whatsapp/evolution";

export default async function IntegrationsSettingsPage() {
  await requireOperatorPermission("admin");
  const bank = getBankConfig();
  const integrations = [
    ["Asaas", Boolean(bank), "Pix, boletos e extrato para conciliação", "/operador/saude"],
    [
      "Consultas de crédito",
      bureauConfigured(),
      "Consultas ao bureau ecredpro com catálogo e preços próprios",
      "/operador/configuracoes/consultas",
    ],
    [
      "E-mail",
      Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL),
      "Envios transacionais pela Resend",
      "/operador/mensagens",
    ],
    ["WhatsApp", Boolean(getEvolutionApiConfig()), "Avisos, lembretes e atendimento", "/operador/whatsapp"],
    [
      "Parecer de IA",
      aiReviewConfigured(),
      "Sugestão para análise humana; nunca decide sozinha",
      "/operador/configuracoes/aprovacao-automatica",
    ],
  ] as const;
  return (
    <AdminScreen>
      <AdminHeading
        eyebrow="Configurações"
        title="Integrações"
        description="Serviços externos ligados ao painel. Testar a conexão não envia nada para clientes nem lojas."
      />
      <div className="grid-2">
        {integrations.map(([name, configured, description, href]) => (
          <AdminPanel key={name} title={name} description={description}>
            <div className="row-actions">
              <AdminBadge tone={configured ? "success" : "warning"}>
                {configured ? "Configuração presente" : "Configuração pendente"}
              </AdminBadge>
              <Link className="btn btn-sm" href={href}>
                Ver configuração
              </Link>
            </div>
            <p className="small muted" style={{ marginTop: 12 }}>
              {configured ? "Conexão não verificada" : "Nenhuma operação é simulada sem credencial válida."}
            </p>
          </AdminPanel>
        ))}
      </div>
    </AdminScreen>
  );
}
