"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ShieldCheck } from "lucide-react";

/**
 * When the admin requires 2FA, the database already denies this operator; this explains why and
 * leaves only Minha conta (where the factor is enrolled) reachable.
 */
export function MfaGate({ required, children }: { required: boolean; children: ReactNode }) {
  const pathname = usePathname();
  if (!required || pathname === "/operador/conta") return <>{children}</>;
  return <div className="page-content"><section className="detail-card max-w-xl">
    <h2><ShieldCheck size={15} className="mr-1 inline" />Verificação em duas etapas obrigatória</h2>
    <p>A administração exige 2FA para todos os operadores. Ative em Minha conta e entre de novo com o código do aplicativo autenticador.</p>
    <Link href="/operador/conta" className="button-primary">Ativar agora</Link>
  </section></div>;
}
