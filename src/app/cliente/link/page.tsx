import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { LinkSignIn } from "./link-sign-in";
import "@/styles/operator-motion.css";
import "../login.css";

export const metadata: Metadata = {
  title: "Entrar · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false }, referrer: "no-referrer",
};
export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** Page opened from the WhatsApp sign-in link. The token stays in the URL fragment; signing in needs a tap. */
export default function CustomerLinkPage() {
  return <main className="capp-login">
    <section className="capp-login-card">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={180} height={60} className="capp-logo" priority />
      <h1>Entrar no seu crediário</h1>
      <LinkSignIn />
      <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
    </section>
  </main>;
}
