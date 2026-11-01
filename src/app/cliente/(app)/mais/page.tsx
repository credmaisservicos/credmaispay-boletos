import Link from "next/link";
import { BookOpen, ChevronRight, FolderOpen, Headset, ShieldAlert, Store } from "lucide-react";
import { InstallApp } from "../../install-app";

const ITEMS = [
  { href: "/cliente/atendimento", icon: Headset, title: "Atendimento", text: "Renegociar, segunda via, mudar vencimento, cancelamento" },
  { href: "/cliente/documentos", icon: FolderOpen, title: "Meus documentos", text: "Contratos, recibos, quitação, extrato anual e calendário" },
  { href: "/cliente/ajuda", icon: ShieldAlert, title: "Ajuda e segurança", text: "Perguntas frequentes, golpes e conferir boleto" },
  { href: "/cliente/financas", icon: BookOpen, title: "Organize suas finanças", text: "Calculadora de orçamento e dicas" },
  { href: "/cliente/lojas", icon: Store, title: "Lojas parceiras", text: "Onde comprar no crediário e indicar amigos" },
];

/** Everything else in the customer app. */
export default function CustomerMorePage() {
  return <>
    <h1 className="capp-title">Mais</h1>
    <div className="capp-list">{ITEMS.map(({ href, icon: Icon, title, text }) => <Link key={href} href={href} className="capp-row">
      <span className="capp-row-icon"><Icon size={18} /></span>
      <span className="capp-row-main"><strong>{title}</strong><small>{text}</small></span>
      <ChevronRight size={18} />
    </Link>)}</div>
    <InstallApp />
    <p className="capp-muted">CredMaisPay · crediário. <a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a></p>
  </>;
}
