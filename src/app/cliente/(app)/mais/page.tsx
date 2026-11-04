import Link from "next/link";
import { Bell, BookOpen, Calculator, ChevronRight, FolderOpen, Gift, Headset, KeyRound, ShieldAlert, Store } from "lucide-react";
import { customerRpc, customerToken, latestNoticeAt } from "@/lib/customer/session";
import { NoticeDot } from "../notice-dot";
import { InstallApp } from "../../install-app";

const ITEMS = [
  { href: "/cliente/avisos", icon: Bell, title: "Avisos", text: "Novidades da CredMaisPay e o que aconteceu nas suas compras" },
  { href: "/cliente/atendimento", icon: Headset, title: "Atendimento", text: "Renegociar, segunda via, mudar vencimento, cancelamento" },
  { href: "/cliente/documentos", icon: FolderOpen, title: "Meus documentos", text: "Contratos, recibos, quitação, extrato anual e calendário" },
  { href: "/cliente/ajuda", icon: ShieldAlert, title: "Ajuda e segurança", text: "Perguntas frequentes, golpes e conferir boleto" },
  { href: "/cliente/financas", icon: BookOpen, title: "Organize suas finanças", text: "Calculadora de orçamento e dicas" },
  { href: "/cliente/simular", icon: Calculator, title: "Simular nova compra", text: "Veja quanto fica cada parcela" },
  { href: "/cliente/seguranca", icon: KeyRound, title: "Segurança e privacidade", text: "Aparelhos, WhatsApp e e-mail, baixar meus dados" },
  { href: "/cliente/lojas", icon: Store, title: "Lojas parceiras", text: "Onde comprar no crediário e indicar amigos" },
];

/** Everything else in the customer app. */
export default async function CustomerMorePage() {
  // "Indique e ganhe" only while the program is on and with a real session (not in demo mode).
  const benefit = await customerToken() ? await customerRpc<string>("public_referral_program", {}) : null;
  const latest = await latestNoticeAt();
  const items = benefit ? [{ href: "/cliente/indique", icon: Gift, title: "Indique e ganhe", text: benefit }, ...ITEMS] : ITEMS;
  return <>
    <h1 className="capp-title">Mais</h1>
    <div className="capp-list">{items.map(({ href, icon: Icon, title, text }) => <Link key={href} href={href} className="capp-row">
      <span className="capp-row-icon"><Icon size={18} /></span>
      <span className="capp-row-main"><strong>{title}{href === "/cliente/avisos" && <> <NoticeDot latest={latest} /></>}</strong><small>{text}</small></span>
      <ChevronRight size={18} />
    </Link>)}</div>
    <InstallApp />
    <p className="capp-muted">CredMaisPay · crediário. <a href="/termos">Termos</a> · <a href="/privacidade">Privacidade</a></p>
  </>;
}
