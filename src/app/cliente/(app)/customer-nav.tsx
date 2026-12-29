"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Bell, BookOpen, Calculator, ChevronRight, FolderOpen, Headset, History, Home, KeyRound, ReceiptText, RefreshCcw, ShieldCheck, ShoppingBag, Store, UserRound } from "lucide-react";

const ITEMS = [
  { href: "/cliente/inicio", label: "Início", icon: Home, related: [] },
  { href: "/cliente/pagamentos", label: "Pagamentos", icon: ReceiptText, related: ["/cliente/negociar"] },
  { href: "/cliente/compras", label: "Compras", icon: ShoppingBag, related: ["/cliente/pos-venda"] },
  { href: "/cliente/mais", label: "Mais", icon: UserRound, related: ["/cliente/atendimento", "/cliente/documentos", "/cliente/ajuda", "/cliente/financas", "/cliente/lojas", "/cliente/simular", "/cliente/seguranca", "/cliente/avisos", "/cliente/indique", "/cliente/historico", "/cliente/oportunidades"] },
];

const isWithin = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

const GROUPS = [
  { label: "Meu crediário", items: [
    { href: "/cliente/inicio", label: "Início", icon: Home },
    { href: "/cliente/pagamentos", label: "Pagamentos", icon: ReceiptText },
    { href: "/cliente/compras", label: "Compras", icon: ShoppingBag },
    { href: "/cliente/negociar", label: "Renegociação", icon: RefreshCcw },
    { href: "/cliente/pos-venda", label: "Pós-venda", icon: ShoppingBag },
  ] },
  { label: "Minha conta", items: [
    { href: "/cliente/documentos", label: "Documentos", icon: FolderOpen },
    { href: "/cliente/avisos", label: "Avisos", icon: Bell },
    { href: "/cliente/historico", label: "Histórico", icon: History },
    { href: "/cliente/seguranca", label: "Segurança e privacidade", icon: KeyRound },
    { href: "/cliente/mais", label: "Mais", icon: UserRound },
  ] },
  { label: "Serviços", items: [
    { href: "/cliente/atendimento", label: "Atendimento", icon: Headset },
    { href: "/cliente/ajuda", label: "Ajuda e proteção", icon: ShieldCheck },
    { href: "/cliente/lojas", label: "Lojas parceiras", icon: Store },
    { href: "/cliente/oportunidades", label: "Minha próxima compra", icon: ShoppingBag },
    { href: "/cliente/simular", label: "Simular compra", icon: Calculator },
    { href: "/cliente/financas", label: "Organizar finanças", icon: BookOpen },
  ] },
];

export function CustomerBreadcrumb() {
  const pathname = usePathname();
  const page = GROUPS.flatMap((group) => group.items).find((item) => isWithin(pathname, item.href));
  const title = pathname === "/cliente/indique" ? "Indique e ganhe" : pathname.startsWith("/cliente/compras/") ? "Detalhes da compra" : page?.label ?? "Minha conta";
  return <nav className="oc-breadcrumb" aria-label="Localização">
    <Link href="/cliente/inicio">Minha conta</Link><ChevronRight size={14} aria-hidden /><span aria-current="page">{title}</span>
  </nav>;
}

/** Stable destinations; the account keeps the existing URL for saved links. */
export function CustomerNav({ notice, variant = "mobile" }: { notice: ReactNode; variant?: "sidebar" | "mobile" }) {
  const pathname = usePathname();
  if (variant === "sidebar") return <nav className="oc-sidebar-content" data-slot="sidebar-content" aria-label="Navegação do cliente">
    {GROUPS.map((group) => <div key={group.label} className="oc-nav-group" data-slot="sidebar-group">
      <p className="oc-nav-label" data-slot="sidebar-group-label">{group.label}</p>
      <ul className="oc-nav-list" data-slot="sidebar-menu">
        {group.items.map(({ href, label, icon: Icon }) => <li key={href} data-slot="sidebar-menu-item">
          <Link href={href} className="oc-nav-link" data-slot="sidebar-menu-button" aria-current={isWithin(pathname, href) ? "page" : undefined}>
            <Icon size={18} aria-hidden /><span>{label}</span>{href === "/cliente/avisos" && notice}
          </Link>
        </li>)}
      </ul>
    </div>)}
  </nav>;
  return <nav className="capp-nav oc-mobile-nav" aria-label="Navegação do app">
    {ITEMS.map(({ href, label, icon: Icon, related }) => <Link key={href} href={href} aria-current={[href, ...related].some((path) => isWithin(pathname, path)) ? "page" : undefined}>
      <span className="capp-nav-icon"><Icon size={20} aria-hidden />{href === "/cliente/mais" && notice}</span><span>{label}</span>
    </Link>)}
  </nav>;
}
