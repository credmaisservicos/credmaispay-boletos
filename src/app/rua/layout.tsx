import type { Metadata, Viewport } from "next";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import { LogOut, UserRound } from "lucide-react";
import { signOut } from "@/app/actions/auth";
import { PendingFeedback } from "@/components/pending-feedback";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { ThemeToggle } from "@/components/theme-toggle";
import { requireRole } from "@/lib/auth/access";
import { FieldModuleNav } from "./field-nav";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "./rua.css";
import "@/styles/shadcn.css";
import "@/styles/erp-mobile.css";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";

export const metadata: Metadata = { title: "Equipe de rua · CredCompras", robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** Street team panel (coordinators and sellers), made for the phone. */
export default async function FieldLayout({ children }: { children: ReactNode }) {
  await requireRole(["field_agent"]);
  return <div className="capp rua">
    <RegisterServiceWorker area="panel" />
    <PendingFeedback />
    <a href="#conteudo" className="skip-link">Pular para o conteúdo</a>
    <header className="capp-top">
      <Link href="/rua"><CredComprasIdentity size="sm" /></Link>
      <div className="capp-top-actions"><ThemeToggle className="capp-link-button" /><Link href="/rua/conta" className="capp-link-button" aria-label="Minha conta"><UserRound size={18} aria-hidden /></Link><form action={signOut}><button type="submit" className="capp-link-button" aria-label="Sair"><LogOut size={18} /></button></form></div>
    </header>
    <main id="conteudo" className="capp-main" tabIndex={-1}>{children}</main>
    <Suspense fallback={null}><FeedbackPop /></Suspense><ButtonColors />
    <FieldModuleNav />
  </div>;
}
