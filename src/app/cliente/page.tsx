import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { loadCustomerOverviewResult } from "@/lib/customer/session";
import { customerDemoEnabled } from "@/lib/customer/demo";
import { LoginFlow } from "./login-flow";
import "@/styles/operator-motion.css";
import "./login.css";

export const metadata: Metadata = {
  title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredMaisPay", statusBarStyle: "default" }, icons: { apple: "/brand/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** Customer app entry: signed in → home; otherwise CPF + code. */
export default async function CustomerLoginPage() {
  await connection();
  // A session with the database unavailable also goes to the app, which offers to try again (no new login).
  if (await loadCustomerOverviewResult()) redirect("/cliente/inicio");
  return <main className="capp-login">
    <section className="capp-login-card">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={180} height={60} className="capp-logo" priority />
      <h1>Entre no seu crediário</h1>
      <p>Veja parcelas, pague boletos, aceite o contrato e fale com a CredMaisPay. Sem senha: você entra com um código.</p>
      <LoginFlow />
      {customerDemoEnabled() && <a href="/cliente/demonstracao" className="capp-link-button action-control">Ver demonstração (dados fictícios, sem login)</a>}
      <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
    </section>
  </main>;
}
