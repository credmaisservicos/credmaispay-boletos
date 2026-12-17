import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { PublicHome } from "@/components/public-home";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { panelForHost } from "./instalar/panel-host";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "CredCompras | Crediário para sua loja",
  description: "Crediário parcelado por boleto, com acompanhamento de vendas e antecipações aprovadas.",
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};

export default async function Home() {
  const requestHeaders = await headers();
  const requestHost = (requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "")
    .split(",")[0].trim().split(":")[0].toLowerCase();
  const publicSiteHost = URL.parse(process.env.PUBLIC_SITE_URL || "https://credcompras.com")?.hostname.toLowerCase();
  if (publicSiteHost && requestHost === publicSiteHost) return <PublicHome />;

  if (getPublicSupabaseConfig()) redirect("/entrar");
  if (process.env.NODE_ENV === "development" && !process.env.APP_URL && !panelForHost(await headers())) redirect("/demo");

  return <main className="status-page">
    <section className="status-page-card">
      <CircleAlert className="mx-auto text-brand" size={32} aria-hidden />
      <h1>Acesso temporariamente indisponível</h1>
      <p>Tente acessar novamente em instantes. Se o problema continuar, fale com a equipe CredCompras.</p>
      <form method="get" action="/" className="status-page-actions">
        <button type="submit" className="button-primary">Tentar novamente</button>
      </form>
    </section>
  </main>;
}
