import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";

const GROUPS = [
  { title: "Operação e comunicação", links: [
    { href: "/operador/fila", title: "Fila e prazo de resposta", description: "Pausas e meta de atendimento." },
    { href: "/operador/fechamento", title: "Meta financeira", description: "Meta mensal e fechamento da operação." },
    { href: "/operador/mensagens", title: "Mensagens automáticas", description: "Textos de e-mail e WhatsApp." },
    { href: "/operador/whatsapp", title: "WhatsApp e alertas", description: "Número e destinatários de alertas." },
  ] },
  { title: "Acesso e manutenção", links: [
    { href: "/operador/equipe", title: "Equipe e permissões", description: "Perfis de acesso e sessões." },
    { href: "/operador/conta", title: "Minha conta", description: "Senha e verificação em duas etapas." },
    { href: "/operador/saude", title: "Saúde do sistema", description: "Backups e tarefas agendadas." },
    { href: "/operador/lgpd", title: "Privacidade", description: "Pedidos de acesso, correção e exclusão de dados." },
  ] },
] as const;

export default async function ManagementSettingsPage() {
  await requireOperatorPermission("admin");
  return <AdminScreen>
    <AdminHeading title="Gestão" description="Acesse as áreas operacionais e administrativas." />
    {GROUPS.map((group) => <AdminPanel key={group.title} title={group.title}>
      <div className="a2-settings-grid">{group.links.map((link) => <Link className="a2-settings-link" href={link.href} prefetch={false} key={link.href}>
        <span><strong>{link.title}</strong><small>{link.description}</small></span><ArrowUpRight size={15} aria-hidden="true" />
      </Link>)}</div>
    </AdminPanel>)}
  </AdminScreen>;
}
