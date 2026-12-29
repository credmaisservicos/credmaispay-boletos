import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { Bell, ChevronRight, UserRound } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { customerToken, loadCustomerOverviewResult } from "@/lib/customer/session";
import { CUSTOMER_DEMO_COOKIE, customerDemoEnabled } from "@/lib/customer/demo";
import { CUSTOMER_OFFLINE_COOKIE } from "@/lib/customer/offline-code";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { CustomerBreadcrumb, CustomerNav } from "./customer-nav";
import { HideValues } from "./hide-values";
import { PendingFeedback } from "@/components/pending-feedback";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { NoticeIndicator } from "./notice-indicator";
import { ReloadButton } from "./reload-button";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { OfflineCodeScope } from "@/components/copy-button";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import "@/styles/operator-motion.css";
import "@/styles/cliente-home.css";
import "./customer-finance.css";
import "@/styles/shadcn.css";
import "@/components/orbyn/orbyn.css";
import "@/styles/orbyn-customer.css";

export const metadata: Metadata = {
  title: "Minha conta · CredCompras", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredCompras", statusBarStyle: "default" }, icons: { icon: "/brand/credcompras.ico", apple: "/brand/credcompras-192.png" },
};
export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** Orbyn sidebar/inset structure with the existing customer session and mobile destinations. */
export default async function CustomerAppLayout({ children }: { children: ReactNode }) {
  await connection();
  const overview = await loadCustomerOverviewResult();
  if (!overview) redirect("/cliente");
  // Display preferences come from cookies, so the first paint already has them (no flash of values or text size).
  const jar = await cookies();
  const demo = customerDemoEnabled() && jar.get(CUSTOMER_DEMO_COOKIE)?.value === "1" && !await customerToken();
  const hidden = jar.get("cmp-hide-values")?.value === "1";
  const large = jar.get("cmp-font")?.value === "large";
  const notice = overview === "unavailable" ? null : <Suspense fallback={null}><NoticeIndicator /></Suspense>;
  const available = overview !== "unavailable";
  return <div className={`orbyn-app orbyn-customer capp${hidden ? " hide-values" : ""}`} data-font={large ? "large" : undefined}>
    {available && <><RegisterServiceWorker area="customer" /><PendingFeedback /></>}
    <a href="#conteudo-cliente" className="capp-skip-link">Pular para o conteúdo</a>
    <aside className="oc-sidebar" data-slot="sidebar" data-variant="inset" aria-label="Área do cliente">
      <div className="oc-sidebar-inner" data-slot="sidebar-inner">
        <div className="oc-sidebar-header" data-slot="sidebar-header">
          <Link href="/cliente/inicio" aria-label="CredCompras, início"><CredComprasIdentity size="sm" /></Link>
          <span>Área do cliente</span>
        </div>
        <CustomerNav variant="sidebar" notice={notice} />
        <div className="oc-sidebar-footer" data-slot="sidebar-footer">
          <Link href="/cliente/mais" className="oc-account">
            <span className="oc-account-icon"><UserRound size={20} aria-hidden /></span>
            <span><strong>{available ? overview.name || "Minha conta" : "Minha conta"}</strong><small>Preferências e acesso</small></span>
            <ChevronRight size={16} aria-hidden />
          </Link>
        </div>
      </div>
    </aside>
    <div className="oc-inset" data-slot="sidebar-inset">
      <header className="capp-top oc-header">
        <Link href="/cliente/inicio" className="oc-mobile-brand" aria-label="CredCompras, início"><CredComprasIdentity size="sm" /></Link>
        <CustomerBreadcrumb />
        <div className="capp-top-actions">
          <HideValues initial={hidden} />
          <Link href="/cliente/avisos" className="capp-link-button" aria-label="Abrir avisos"><span className="capp-nav-icon"><Bell size={20} aria-hidden />{notice}</span></Link>
          <Link href="/cliente/mais" className="capp-link-button oc-header-account" aria-label="Minha conta e preferências"><UserRound size={20} aria-hidden /></Link>
        </div>
      </header>
      <main id="conteudo-cliente" className="capp-main oc-main" tabIndex={-1}>
        {available ? <>
          {demo && <p className="capp-demo-notice" role="status">Demonstração · dados fictícios. Gravações e pagamentos desativados.</p>}
          {!demo && getBankConfig()?.environment === "sandbox" && <p className="capp-demo-notice" role="status">Ambiente de teste · boletos e Pix desta tela não são cobranças reais.</p>}
          <ConnectionNotice className="capp-toast is-bad capp-offline" message="Sem conexão com a internet. Os valores podem estar desatualizados e pagamentos feitos agora só aparecem quando a conexão voltar." />
          <OfflineCodeScope marker={demo ? undefined : jar.get(CUSTOMER_OFFLINE_COOKIE)?.value}>{children}</OfflineCodeScope>
        </> : <section className="capp-card capp-route-error" role="alert">
          <h1>Não foi possível carregar, tentar de novo?</h1>
          <p className="capp-muted">Não conseguimos falar com o sistema agora. Sua sessão continua ativa: confira a internet e tente de novo em instantes.</p>
          <ReloadButton />
        </section>}
      </main>
    </div>
    {available && <Suspense fallback={null}><FeedbackPop rootId="conteudo-cliente" /></Suspense>}
    <CustomerNav notice={notice} />
  </div>;
}
