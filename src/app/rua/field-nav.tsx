"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Users, Wallet } from "lucide-react";

const ITEMS = [
  { href: "/rua", label: "Hoje", icon: Home, related: ["/rua/agenda", "/rua/nova"] },
  { href: "/rua/oportunidades", label: "Contatos", icon: Users, related: [] },
  { href: "/rua/comissoes", label: "Ganhos", icon: Wallet, related: ["/rua/metas"] },
];

/** Rendered once by the field layout so every field page has it. */
export function FieldModuleNav() {
  const pathname = usePathname();
  return <nav aria-label="Comercial de rua" className="rua-tabs">
    {ITEMS.map(({ href, label, icon: Icon, related }) => {
      const active = pathname === href || related.includes(pathname) || (href !== "/rua" && pathname.startsWith(`${href}/`));
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}><Icon size={20} aria-hidden />{label}</Link>;
    })}
  </nav>;
}

export function FieldEarningsNav({ month, current }: { month: string; current: "comissoes" | "metas" }) {
  return <nav className="rua-earnings-nav" aria-label="Ganhos">
    <Link href={`/rua/comissoes?mes=${month}`} className={`ob-chip${current === "comissoes" ? " is-on" : ""}`} aria-current={current === "comissoes" ? "page" : undefined}>Comissões</Link>
    <Link href={`/rua/metas?mes=${month}`} className={`ob-chip${current === "metas" ? " is-on" : ""}`} aria-current={current === "metas" ? "page" : undefined}>Metas e resultados</Link>
  </nav>;
}
