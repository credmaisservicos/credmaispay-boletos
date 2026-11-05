import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import { LogOut } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { latestNoticeAt, loadCustomerOverviewResult } from "@/lib/customer/session";
import { InstallApp } from "../install-app";
import { CustomerNav } from "./customer-nav";
import { HideValues } from "./hide-values";
import { ThemeToggle } from "@/components/theme-toggle";
import { PendingFeedback } from "@/components/pending-feedback";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { FontSize } from "./font-size";
import { ReloadButton } from "./reload-button";
import "@/styles/cliente-wave.css";

export const metadata: Metadata = {
  title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredMaisPay", statusBarStyle: "default" }, icons: { apple: "/brand/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#0867f2" };

/** Signed-in customer app shell: header and bottom navigation (installable on the phone). */
export default async function CustomerAppLayout({ children }: { children: ReactNode }) {
  await connection();
  const overview = await loadCustomerOverviewResult();
  if (!overview) redirect("/cliente");
  // Display preferences come from cookies, so the first paint already has them (no flash of values or text size).
  const jar = await cookies();
  const hidden = jar.get("cmp-hide-values")?.value === "1";
  const large = jar.get("cmp-font")?.value === "large";
  const header = <header className="capp-top">
    <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority />
    <div className="capp-top-actions"><ThemeToggle className="capp-link-button" /><FontSize initial={large} /><HideValues initial={hidden} /><InstallApp variant="compact" /><form action="/api/cliente/sair" method="post"><button type="submit" className="capp-link-button" aria-label="Sair"><LogOut size={18} /></button></form></div>
  </header>;
  // Database or network failure: keep the session and offer to try again (no redirect to the login).
  if (overview === "unavailable") return <div className="capp" data-font={large ? "large" : undefined}>
    <a href="#conteudo-cliente" className="capp-skip-link">Pular para o conteúdo</a>
    {header}
    <main id="conteudo-cliente" className="capp-main" tabIndex={-1}>
      <section className="capp-card capp-route-error" role="alert">
        <h1>Não foi possível carregar, tentar de novo?</h1>
        <p className="capp-muted">Não conseguimos falar com o sistema agora. Sua sessão continua ativa: confira a internet e tente de novo em instantes.</p>
        <ReloadButton />
      </section>
    </main>
  </div>;
  const latest = await latestNoticeAt();
  return <div className={`capp${hidden ? " hide-values" : ""}`} data-font={large ? "large" : undefined}>
    <PendingFeedback />
    <a href="#conteudo-cliente" className="capp-skip-link">Pular para o conteúdo</a>
    {header}
    <main id="conteudo-cliente" className="capp-main" tabIndex={-1}>
      <ConnectionNotice className="capp-toast is-bad capp-offline" message="Sem conexão com a internet. Os valores podem estar desatualizados e pagamentos feitos agora só aparecem quando a conexão voltar." />
      {children}
    </main>
    <CustomerNav latest={latest} />
  </div>;
}
