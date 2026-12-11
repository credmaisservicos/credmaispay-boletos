import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { loadCustomerOverviewResult } from "@/lib/customer/session";
import { customerDemoEnabled } from "@/lib/customer/demo";
import { CONTACT_PREFERENCES_PATH } from "@/lib/customer/contact-preferences";
import { LoginFlow } from "./login-flow";
import "./login.css";
import { AuthCard } from "../entrar/auth-card";

export const metadata: Metadata = {
  title: "Minha conta · CredCompras", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredCompras", statusBarStyle: "default" }, icons: { icon: "/brand/credcompras.ico", apple: "/brand/credcompras-192.png" },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

/** Customer app entry: signed in → home; otherwise CPF + code. */
export default async function CustomerLoginPage({ searchParams }: { searchParams: Promise<{ confirmar_compra?: string; preferencias?: string }> }) {
  await connection();
  const { confirmar_compra: saleId, preferencias } = await searchParams;
  const confirmation = saleId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saleId)
    ? `/cliente/compras/${saleId}#contrato` : null;
  const returnTo = confirmation ?? (preferencias === "1" ? CONTACT_PREFERENCES_PATH : null);
  // A session with the database unavailable also goes to the app, which offers to try again (no new login).
  if (!confirmation && await loadCustomerOverviewResult()) redirect(returnTo ?? "/cliente/inicio");
  return <AuthCard title={confirmation ? "Confirme seu acesso para assinar" : returnTo ? "Entre para gerenciar suas preferências" : "Entre no seu crediário"} customer>
    <LoginFlow returnTo={returnTo} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} />
    {!returnTo && <Link href="/cliente/cadastro" className="capp-link-button action-control">Entrar com e-mail do cadastro da loja</Link>}
    {!returnTo && customerDemoEnabled() && <a href="/cliente/demonstracao" className="capp-link-button action-control">Ver demonstração (dados fictícios, sem login)</a>}
    <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
  </AuthCard>;
}
