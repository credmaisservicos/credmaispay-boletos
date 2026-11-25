import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { panelForHost } from "./instalar/panel-host";

export const dynamic = "force-dynamic";

export default async function Home() {
  if (getPublicSupabaseConfig()) redirect("/entrar");
  if (process.env.NODE_ENV === "development" && !process.env.APP_URL && !panelForHost(await headers())) redirect("/demo");

  return <main className="status-page">
    <section className="status-page-card">
      <CircleAlert className="mx-auto text-brand" size={32} aria-hidden />
      <h1>Acesso temporariamente indisponível</h1>
      <p>Tente acessar novamente em instantes. Se o problema continuar, fale com a equipe CredMaisPay.</p>
      <form method="get" action="/" className="status-page-actions">
        <button type="submit" className="button-primary">Tentar novamente</button>
      </form>
    </section>
  </main>;
}
