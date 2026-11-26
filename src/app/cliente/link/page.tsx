import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { ShieldCheck } from "lucide-react";
import { LinkSignIn } from "./link-sign-in";
import "../login.css";
import { AuthCard } from "../../entrar/auth-card";

export const metadata: Metadata = {
  title: "Entrar · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false }, referrer: "no-referrer",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

/** Page opened from the WhatsApp sign-in link. The token stays in the URL fragment; signing in needs a tap. */
export default async function CustomerLinkPage() {
  await connection();
  return <AuthCard title="Entrar no seu crediário" customer>
    <LinkSignIn />
    <p className="capp-footnote"><ShieldCheck size={13} /> Acesso pessoal. <Link href="/termos">Termos</Link> · <Link href="/privacidade">Privacidade</Link></p>
  </AuthCard>;
}
