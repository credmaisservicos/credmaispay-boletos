import type { ReactNode } from "react";
import { signOut } from "@/app/actions/auth";
import StoreLayout from "@/app/loja/layout";
import { getAccessContext } from "@/lib/auth/access";
import { CredComprasIdentity } from "@/components/credcompras-identity";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import "@/styles/units.css";
import "@/components/chronicle/theme.css";
import "./network.css";
import "@/styles/shadcn.css";
import "@/styles/chronicle-store.css";

export default async function UnitsLayout({ children }: { children: ReactNode }) {
  const context = await getAccessContext(["store_admin", "store_staff"]);
  const member = context?.membership;
  if (member?.active && member.store_id && !context?.unit.needsChoice && (member.role === "store_admin" || member.role === "store_staff")) {
    return <StoreLayout><div className="units-page units-in-store">{children}</div></StoreLayout>;
  }
  return <div className="units-page">
    <RegisterServiceWorker area="panel" />
    <header className="chronicle-page units-top"><CredComprasIdentity /><form action={signOut}><button className="chronicle-button" type="submit">Sair</button></form></header>
    <main id="conteudo">{children}</main>
  </div>;
}
