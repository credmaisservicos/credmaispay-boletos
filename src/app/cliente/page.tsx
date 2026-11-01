import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { loadCustomerOverview } from "@/lib/customer/session";
import { LoginFlow } from "./login-flow";

export const metadata: Metadata = { title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false } };

/** Customer app entry: signed in → home; otherwise CPF + code. */
export default async function CustomerLoginPage() {
  await connection();
  if (await loadCustomerOverview()) redirect("/cliente/inicio");
  return <main className="capp-login">
    <section className="capp-login-card">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={180} height={60} className="capp-logo" priority />
      <h1>Suas compras no crediário</h1>
      <p>Parcelas, boletos, contrato, pagamentos e atendimento em um só lugar. Sem senha: você entra com um código.</p>
      <LoginFlow />
      <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
    </section>
  </main>;
}
