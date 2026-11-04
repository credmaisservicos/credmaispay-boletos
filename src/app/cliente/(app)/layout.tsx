import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import { LogOut } from "lucide-react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { loadCustomerOverview } from "@/lib/customer/session";
import { InstallApp } from "../install-app";
import { CustomerNav } from "./customer-nav";
import { HideValues } from "./hide-values";
import { ThemeToggle } from "@/components/theme-toggle";
import { PendingFeedback } from "@/components/pending-feedback";
import { FontSize } from "./font-size";

export const metadata: Metadata = {
  title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "CredMaisPay", statusBarStyle: "default" }, icons: { apple: "/brand/apple-touch-icon.png" },
};
export const viewport: Viewport = { themeColor: "#0867f2" };

/** Signed-in customer app shell: header and bottom navigation (installable on the phone). */
export default async function CustomerAppLayout({ children }: { children: ReactNode }) {
  await connection();
  const overview = await loadCustomerOverview();
  if (!overview) redirect("/cliente");
  return <div className="capp">
    <PendingFeedback />
    <header className="capp-top">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority />
      <div className="capp-top-actions"><ThemeToggle className="capp-link-button" /><FontSize /><HideValues /><InstallApp variant="compact" /><form action="/api/cliente/sair" method="post"><button type="submit" className="capp-link-button" aria-label="Sair"><LogOut size={18} /></button></form></div>
    </header>
    <main className="capp-main">{children}</main>
    <CustomerNav />
  </div>;
}
