"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Home, Target, Users, Wallet } from "lucide-react";

const ITEMS = [
  { href: "/rua", label: "Início", icon: Home },
  { href: "/rua/agenda", label: "Agenda", icon: CalendarDays },
  { href: "/rua/oportunidades", label: "Contatos", icon: Users },
  { href: "/rua/metas", label: "Metas", icon: Target },
  { href: "/rua/comissoes", label: "Comissões", icon: Wallet },
];

/** Rendered once by the field layout so every field page has it. */
export function FieldModuleNav() {
  const pathname = usePathname();
  return <nav aria-label="Comercial de rua" className="rua-tabs">
    {ITEMS.map(({ href, label, icon: Icon }) => {
      const active = href === "/rua" ? pathname === href || pathname === "/rua/nova" : pathname === href || pathname.startsWith(`${href}/`);
      return <Link key={href} href={href} aria-current={active ? "page" : undefined}><Icon size={20} aria-hidden />{label}</Link>;
    })}
  </nav>;
}
