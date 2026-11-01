import type { Metadata } from "next";
import type { ReactNode } from "react";
import Image from "next/image";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { loadCustomerOverview } from "@/lib/customer/session";
import { CustomerNav } from "./customer-nav";

export const metadata: Metadata = { title: "Minha conta · CredMaisPay", manifest: "/cliente/manifest.webmanifest", robots: { index: false, follow: false } };

/** Signed-in customer app shell: header and bottom navigation (installable on the phone). */
export default async function CustomerAppLayout({ children }: { children: ReactNode }) {
  await connection();
  const overview = await loadCustomerOverview();
  if (!overview) redirect("/cliente");
  return <div className="capp">
    <header className="capp-top">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={130} height={44} className="capp-logo-small" priority />
      <form action="/api/cliente/sair" method="post"><button type="submit" className="capp-link-button">Sair</button></form>
    </header>
    <main className="capp-main">{children}</main>
    <CustomerNav />
  </div>;
}
