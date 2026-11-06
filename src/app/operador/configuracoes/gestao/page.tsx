import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { requireOperatorPermission } from "@/lib/operator/context";
import { SettingsPageHeading } from "../settings-page-heading";

const groups = [
  { label: "Operação e comunicação", links: [
    { href: "/operador/fila", label: "Fila e prazo de resposta", description: "Pausar a fila e ajustar a meta de resposta em Configurar a fila." },
    { href: "/operador/fechamento", label: "Meta financeira", description: "Definir a meta mensal e acompanhar o fechamento da operação." },
    { href: "/operador/mensagens", label: "Modelos de mensagens", description: "Editar os textos automáticos de e-mail e WhatsApp." },
    { href: "/operador/whatsapp", label: "WhatsApp e alertas", description: "Gerenciar a conexão do número e os destinatários dos alertas." },
  ] },
  { label: "Acesso e manutenção", links: [
    { href: "/operador/equipe", label: "Equipe e permissões", description: "Gerenciar operadores, perfis de acesso e sessões da equipe." },
    { href: "/operador/conta", label: "Minha conta e segurança", description: "Ajustar sua conta pessoal, senha e verificação em duas etapas." },
    { href: "/operador/saude", label: "Backups e rotinas", description: "Consultar a saúde do sistema e a execução dos backups e tarefas agendadas." },
    { href: "/operador/lgpd", label: "Solicitações de privacidade", description: "Acompanhar pedidos de acesso, correção e exclusão de dados." },
  ] },
] as const;

export default async function ManagementSettingsPage() {
  await requireOperatorPermission("admin");
  return <>
    <SettingsPageHeading section="gestao" />
    <p className="status-explainer">Acesse cada área para consultar ou alterar suas configurações.</p>
    {groups.map(group => <section className="settings-overview-group" key={group.label} aria-label={group.label}>
      <h2>{group.label}</h2><div className="settings-overview-grid">{group.links.map(link => <Link className="settings-overview-card" href={link.href} prefetch={false} key={link.href}>
        <div><strong>{link.label}</strong><p>{link.description}</p></div><ChevronRight size={18} aria-hidden="true" />
      </Link>)}</div>
    </section>)}
  </>;
}
