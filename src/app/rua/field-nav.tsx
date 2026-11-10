"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/rua", label: "Início" },
  { href: "/rua/agenda", label: "Agenda" },
  { href: "/rua/oportunidades", label: "Oportunidades" },
  { href: "/rua/metas", label: "Metas" },
  { href: "/rua/comissoes", label: "Comissões" },
];

/** Rendered once by the field layout so every field page has it. */
export function FieldModuleNav() {
  const pathname = usePathname();
  return <nav aria-label="Comercial de rua" className="capp-form-row">
    {ITEMS.map(({ href, label }) => <Link key={href} href={href} className="capp-button is-secondary" aria-current={pathname === href || (href !== "/rua" && pathname.startsWith(`${href}/`)) ? "page" : undefined}>{label}</Link>)}
  </nav>;
}
