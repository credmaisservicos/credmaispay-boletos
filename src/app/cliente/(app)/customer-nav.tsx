"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Headset, Home, ReceiptText, ShoppingBag } from "lucide-react";

const ITEMS = [
  { href: "/cliente/inicio", label: "Início", icon: Home },
  { href: "/cliente/compras", label: "Compras", icon: ShoppingBag },
  { href: "/cliente/pagamentos", label: "Pagamentos", icon: ReceiptText },
  { href: "/cliente/atendimento", label: "Atendimento", icon: Headset },
];

/** Bottom navigation of the customer app. */
export function CustomerNav() {
  const pathname = usePathname();
  return <nav className="capp-nav" aria-label="Navegação do app">
    {ITEMS.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href || pathname.startsWith(`${href}/`) ? "page" : undefined}><Icon size={20} /><span>{label}</span></Link>)}
  </nav>;
}
