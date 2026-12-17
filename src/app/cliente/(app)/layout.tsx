import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import Link from "next/link";
import { Bell } from "lucide-react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { customerToken, loadCustomerOverviewResult } from "@/lib/customer/session";
import { CUSTOMER_DEMO_COOKIE, customerDemoEnabled } from "@/lib/customer/demo";
import { CUSTOMER_OFFLINE_COOKIE } from "@/lib/customer/offline-code";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { CustomerNav } from "./customer-nav";
import { HideValues } from "./hide-values";
import { PendingFeedback } from "@/components/pending-feedback";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { NoticeIndicator } from "./notice-indicator";
import { ReloadButton } from "./reload-button";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { OfflineCodeScope } from "@/components/copy-button";
import "@/styles/operator-motion.css";
import "@/styles/cliente-home.css";
import "./customer-finance.css";
import "@/styles/shadcn.css";
import "@/styles/erp-mobile.css";
import { FeedbackPop } from "@/components/erp/feedback-pop";
import { ButtonColors } from "@/components/erp/button-colors";

export const metadata: Metadata = {
  title: "Minha conta · CredCompras", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredCompras", statusBarStyle: "default" }, icons: { icon: "/brand/credcompras.ico", apple: "/brand/credcompras-192.png" },
};
export const viewport: Viewport = { themeColor: "#0a0a0a" };

/** Signed-in customer app shell: header and bottom navigation (installable on the phone). */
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
  const header = <header className="capp-top">
    <Link href="/cliente/inicio" aria-label="CredCompras, início"><CredComprasIdentity /></Link>
    <div className="capp-top-actions"><HideValues initial={hidden} /><Link href="/cliente/avisos" className="capp-link-button" aria-label="Abrir avisos"><span className="capp-nav-icon"><Bell size={20} aria-hidden />{notice}</span></Link></div>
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
  return <div className={`capp${hidden ? " hide-values" : ""}`} data-font={large ? "large" : undefined}>
    <RegisterServiceWorker area="customer" />
    <PendingFeedback />
    <a href="#conteudo-cliente" className="capp-skip-link">Pular para o conteúdo</a>
    {header}
    <main id="conteudo-cliente" className="capp-main" tabIndex={-1}>
      {demo && <p className="capp-demo-notice" role="status">Demonstração · dados fictícios. Gravações e pagamentos desativados.</p>}
      {!demo && getBankConfig()?.environment === "sandbox" && <p className="capp-demo-notice" role="status">Ambiente de teste · boletos e Pix desta tela não são cobranças reais.</p>}
      <ConnectionNotice className="capp-toast is-bad capp-offline" message="Sem conexão com a internet. Os valores podem estar desatualizados e pagamentos feitos agora só aparecem quando a conexão voltar." />
      <OfflineCodeScope marker={demo ? undefined : jar.get(CUSTOMER_OFFLINE_COOKIE)?.value}>{children}</OfflineCodeScope>
    </main>
    <Suspense fallback={null}><FeedbackPop rootId="conteudo-cliente" /></Suspense><ButtonColors />
    <CustomerNav notice={notice} />
  </div>;
}
