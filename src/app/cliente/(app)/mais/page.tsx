import Link from "next/link";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { Bell, BookOpen, Calculator, ChevronRight, FolderOpen, Gift, Headset, History, KeyRound, LogOut, ShieldAlert, Store, UserRound } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { maskCpf } from "@/lib/ui/masks";
import { ThemeToggle } from "@/components/theme-toggle";
import { FontSize } from "../font-size";
import { NoticeIndicator } from "../notice-indicator";
import { InstallApp } from "../../install-app";

export default async function CustomerMorePage({ searchParams }: { searchParams: Promise<{ indicacao?: string }> }) {
  const overview = await requireCustomerOverview();
  const token = await customerToken();
  const [benefit, jar, params] = await Promise.all([
    token ? customerRpc<string>("public_referral_program", {}) : Promise.resolve(null), cookies(), searchParams,
  ]);
  if (overview.registration) return <>
    <div className="capp-page-heading"><h1 className="capp-title">Sua conta</h1></div>
    <section className="capp-account-profile" aria-label="Seus dados">
      <span className="capp-avatar"><UserRound size={26} aria-hidden /></span>
      <div><strong>{overview.name}</strong><p>Cadastro na {overview.registration.store}</p></div>
    </section>
    <p className="capp-muted">Já comprou no crediário? Saia e entre com o CPF usado na compra para acessar seus contratos e parcelas.</p>
    <InstallApp />
    <form action="/api/cliente/sair" method="post"><button type="submit" className="capp-button is-secondary capp-logout"><LogOut size={18} aria-hidden /> Sair da conta</button></form>
  </>;
  const groups = [
    { title: "Encontrar documentos e ajuda", items: [
      { href: "/cliente/documentos", icon: FolderOpen, title: "Meus documentos", text: "Contratos, recibos e declarações" },
      { href: "/cliente/atendimento", icon: Headset, title: "Atendimento", text: "Abra ou acompanhe um pedido" },
      { href: "/cliente/avisos", icon: Bell, title: "Avisos", text: "Comunicados e respostas recentes" },
      { href: "/cliente/historico", icon: History, title: "Meu histórico", text: "Interesses, atendimentos e pós-venda" },
      { href: "/cliente/ajuda", icon: ShieldAlert, title: "Ajuda e proteção", text: "Confira boletos e links oficiais" },
    ] },
    { title: "Cuidar do acesso", items: [
      { href: "/cliente/seguranca", icon: KeyRound, title: "Segurança e privacidade", text: "Contatos, biometria, aparelhos e dados pessoais" },
    ] },
    { title: "Próxima compra", items: [
      { href: "/cliente/lojas", icon: Store, title: "Lojas parceiras", text: "Encontre onde comprar com a CredMaisPay" },
      { href: "/cliente/oportunidades", icon: Store, title: "Minha próxima compra", text: "Salve intenções de compra e acompanhe o contato da loja" },
      { href: "/cliente/simular", icon: Calculator, title: "Simular uma compra", text: "Veja como as parcelas cabem no seu orçamento" },
      { href: "/cliente/financas", icon: BookOpen, title: "Organize suas finanças", text: "Seu orçamento e dicas para o dia a dia" },
      ...(benefit ? [{ href: "/cliente/indique", icon: Gift, title: "Indique e ganhe", text: benefit }] : []),
    ] },
  ];
  return <>
    <div className="capp-page-heading"><h1 className="capp-title">Sua conta</h1></div>
    {params.indicacao === "indisponivel" && <p className="capp-toast is-info" role="status">O programa de indicações está indisponível agora.</p>}
    <section className="capp-account-profile" aria-label="Seus dados">
      <span className="capp-avatar"><UserRound size={26} aria-hidden /></span>
      <div><strong>{overview.name || "Cliente CredMaisPay"}</strong><p>CPF {maskCpf(overview.cpf)}</p></div>
    </section>
    {groups.map((group) => <section key={group.title} className="capp-section">
      <div className="capp-section-head"><h2>{group.title}</h2></div>
      <div className="capp-account-group">{group.items.map(({ href, icon: Icon, title, text }) => <Link key={href} href={href} className="capp-row">
        <span className="capp-row-icon"><Icon size={20} aria-hidden /></span>
        <span className="capp-row-main"><strong>{title}{href === "/cliente/avisos" && <> <Suspense fallback={null}><NoticeIndicator /></Suspense></>}</strong><small>{text}</small></span>
        <ChevronRight size={17} aria-hidden />
      </Link>)}</div>
    </section>)}
    <details className="capp-card capp-fold">
      <summary>Preferências <ChevronRight size={18} aria-hidden /></summary>
      <div className="capp-fold-body">
        <div className="capp-preference-row"><Link href="/cliente/seguranca#lembretes" className="capp-back-link action-control">Gerenciar notificações e lembretes</Link></div>
        <div className="capp-preference-row"><span>Aparência</span><ThemeToggle className="capp-link-button" /></div>
        <div className="capp-preference-row"><span>Tamanho do texto</span><FontSize initial={jar.get("cmp-font")?.value === "large"} /></div>
      </div>
    </details>
    <InstallApp />
    <form action="/api/cliente/sair" method="post"><button type="submit" className="capp-button is-secondary capp-logout"><LogOut size={18} aria-hidden /> Sair da conta</button></form>
    <p className="capp-muted capp-account-footer">CredMaisPay · <a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a></p>
  </>;
}
