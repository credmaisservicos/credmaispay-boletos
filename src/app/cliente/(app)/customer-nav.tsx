"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, LayoutGrid, ReceiptText, ShoppingBag } from "lucide-react";
import { NoticeDot } from "./notice-dot";

const ITEMS = [
  { href: "/cliente/inicio", label: "Início", icon: Home },
  { href: "/cliente/compras", label: "Compras", icon: ShoppingBag },
  { href: "/cliente/pagamentos", label: "Pagamentos", icon: ReceiptText },
  { href: "/cliente/mais", label: "Mais", icon: LayoutGrid },
];

/** Bottom navigation of the customer app; "Mais" gets a dot when there is an unseen notice or reply. */
export function CustomerNav({ latest }: { latest: string | null }) {
  const pathname = usePathname();
  return <nav className="capp-nav" aria-label="Navegação do app">
    {ITEMS.map(({ href, label, icon: Icon }) => <Link key={href} href={href} aria-current={pathname === href || pathname.startsWith(`${href}/`) || (href === "/cliente/mais" && ["/cliente/atendimento", "/cliente/documentos", "/cliente/ajuda", "/cliente/financas", "/cliente/lojas", "/cliente/simular", "/cliente/seguranca", "/cliente/avisos", "/cliente/indique"].some((path) => pathname.startsWith(path))) ? "page" : undefined}>
      <span className="capp-nav-icon"><Icon size={20} aria-hidden />{href === "/cliente/mais" && <NoticeDot latest={latest} />}</span><span>{label}</span>
    </Link>)}
  </nav>;
}
