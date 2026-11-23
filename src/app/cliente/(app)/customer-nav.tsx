"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Home, UserRound, ReceiptText, ShoppingBag } from "lucide-react";

const ITEMS = [
  { href: "/cliente/inicio", label: "Início", icon: Home, related: [] },
  { href: "/cliente/pagamentos", label: "Pagamentos", icon: ReceiptText, related: ["/cliente/negociar"] },
  { href: "/cliente/compras", label: "Compras", icon: ShoppingBag, related: ["/cliente/pos-venda"] },
  { href: "/cliente/mais", label: "Conta", icon: UserRound, related: ["/cliente/atendimento", "/cliente/documentos", "/cliente/ajuda", "/cliente/financas", "/cliente/lojas", "/cliente/simular", "/cliente/seguranca", "/cliente/avisos", "/cliente/indique", "/cliente/historico", "/cliente/oportunidades"] },
];

const isWithin = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** Stable destinations; the account keeps the existing URL for saved links. */
export function CustomerNav({ notice }: { notice: ReactNode }) {
  const pathname = usePathname();
  return <nav className="capp-nav" aria-label="Navegação do app">
    {ITEMS.map(({ href, label, icon: Icon, related }) => <Link key={href} href={href} aria-current={[href, ...related].some((path) => isWithin(pathname, path)) ? "page" : undefined}>
      <span className="capp-nav-icon"><Icon size={20} aria-hidden />{href === "/cliente/mais" && notice}</span><span>{label}</span>
    </Link>)}
  </nav>;
}
