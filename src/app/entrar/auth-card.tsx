import Image from "next/image";
import type { ReactNode } from "react";

export function AuthCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return <main className="status-page">
    <section className="auth-card before:!hidden" aria-labelledby="auth-title">
      <Image className="mb-6 h-auto w-36" src="/brand/credmaispay.png" alt="CredMaisPay" width={164} height={55} priority />
      <h1 id="auth-title" className="text-2xl font-bold tracking-tight">{title}</h1>
      {description && <p>{description}</p>}
      {children}
    </section>
  </main>;
}
