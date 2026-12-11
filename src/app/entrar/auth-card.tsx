import Image from "next/image";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { AnimatedGradient } from "./animated-gradient";
import { panelForHost } from "../instalar/panel-host";

export async function AuthCard({ title, description, customer, children }: { title: string; description?: string; customer?: boolean; children: ReactNode }) {
  const operator = !customer && panelForHost(await headers()) === "operator";
  return <main className={customer ? "auth-page capp-login" : "auth-page"}>
    <div className="auth-background" aria-hidden="true"><AnimatedGradient /></div>
    <section className={customer ? "auth-card capp-login-card" : "auth-card"} aria-labelledby="auth-title">
      {operator
        ? <Image className="auth-logo" src="/brand/credmaispay.png" alt="CredMaisPay" width={168} height={56} priority />
        : <Image className="auth-logo credcompras-auth-logo" src="/brand/credcompras.png" alt="CredCompras" width={216} height={72} priority />}
      <h1 id="auth-title">{title}</h1>
      {description && <p className="auth-intro">{description}</p>}
      {children}
    </section>
  </main>;
}
