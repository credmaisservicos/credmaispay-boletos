import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { loadCustomerOverviewResult } from "@/lib/customer/session";
import { customerDemoEnabled } from "@/lib/customer/demo";
import { LoginFlow } from "./login-flow";
import "./login.css";
import { AuthCard } from "../entrar/auth-card";

export const metadata: Metadata = {
  title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredMaisPay", statusBarStyle: "default" }, icons: { apple: "/brand/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#ffffff" };

/** Customer app entry: signed in → home; otherwise CPF + code. */
export default async function CustomerLoginPage({ searchParams }: { searchParams: Promise<{ confirmar_compra?: string }> }) {
  await connection();
  const { confirmar_compra: saleId } = await searchParams;
  const returnTo = saleId && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saleId)
    ? `/cliente/compras/${saleId}#contrato` : null;
  // A session with the database unavailable also goes to the app, which offers to try again (no new login).
  if (!returnTo && await loadCustomerOverviewResult()) redirect("/cliente/inicio");
  return <AuthCard title={returnTo ? "Confirme seu acesso para assinar" : "Entre no seu crediário"} customer>
    <LoginFlow returnTo={returnTo} turnstileSiteKey={process.env.TURNSTILE_SITE_KEY} />
    {!returnTo && <Link href="/cliente/cadastro" className="capp-link-button action-control">Entrar com e-mail do cadastro da loja</Link>}
    {!returnTo && customerDemoEnabled() && <a href="/cliente/demonstracao" className="capp-link-button action-control">Ver demonstração (dados fictícios, sem login)</a>}
    <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
  </AuthCard>;
}
