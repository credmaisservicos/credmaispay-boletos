"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCcw } from "lucide-react";

export function PageSkeleton({ variant = "panel" }: { variant?: "panel" | "customer" }) {
  if (variant === "customer") return <div className="capp-skeleton" aria-busy="true" aria-label="Carregando">
    <span className="screen-reader-only" role="status" aria-live="polite">Carregando conteúdo</span>
    <span className="skeleton h-40 w-full" />
    {Array.from({ length: 3 }, (_, index) => <div key={index} className="capp-card"><span className="skeleton h-4 w-32" /><span className="skeleton h-7 w-40" /><span className="skeleton h-10 w-full" /></div>)}
  </div>;
  return <div className="page-content" aria-busy="true" aria-label="Carregando">
    <span className="screen-reader-only" role="status" aria-live="polite">Carregando conteúdo</span>
    <div className="page-heading"><div><span className="skeleton h-3 w-24" /><span className="skeleton mt-3 h-7 w-64" /></div></div>
    <section className="metric-grid">
      {Array.from({ length: 4 }, (_, index) => <div key={index} className="metric-card"><span className="skeleton h-3 w-28" /><span className="skeleton mt-4 h-6 w-16" /></div>)}
    </section>
    <section className="panel p-5">
      {Array.from({ length: 5 }, (_, index) => <span key={index} className="skeleton mb-3 h-9 w-full" />)}
    </section>
  </div>;
}

export function RouteError({ error, retry, homeHref, homeLabel, variant = "panel" }: { error: unknown; retry: () => void; homeHref: string; homeLabel: string; variant?: "panel" | "customer" }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  if (variant === "customer") return <section className="capp-card capp-route-error" role="alert">
    <h1>Não foi possível carregar, tentar de novo?</h1>
    <p className="capp-muted">Confira a internet e tente de novo. Sua sessão continua ativa. Se o problema continuar, fale com a CredMaisPay.</p>
    <button type="button" className="capp-button" onClick={() => retry()}><RotateCcw size={16} aria-hidden /> Tentar de novo</button>
    <Link href={homeHref} className="capp-button is-secondary">{homeLabel}</Link>
  </section>;
  return <div className="page-content">
    <section className="panel mx-auto max-w-lg p-6 text-center">
      <h1 className="m-0 text-lg font-bold">Não foi possível carregar esta tela</h1>
      <p className="mt-2 text-xs text-muted">Verifique a conexão e tente novamente. Se o problema continuar, procure o suporte CredMaisPay.</p>
      <div className="mt-5 flex justify-center gap-2">
        <button type="button" className="button-primary" onClick={() => retry()}><RotateCcw size={14} /> Tentar novamente</button>
        <Link href={homeHref} className="button-secondary">{homeLabel}</Link>
      </div>
    </section>
  </div>;
}
