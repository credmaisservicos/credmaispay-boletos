"use client";

import Link from "next/link";
import { useEffect } from "react";
import { RotateCcw } from "lucide-react";

export function PageSkeleton() {
  return <div className="page-content" aria-busy="true" aria-label="Carregando">
    <div className="page-heading"><div><span className="skeleton h-3 w-24" /><span className="skeleton mt-3 h-7 w-64" /></div></div>
    <section className="metric-grid">
      {Array.from({ length: 4 }, (_, index) => <div key={index} className="metric-card"><span className="skeleton h-3 w-28" /><span className="skeleton mt-4 h-6 w-16" /></div>)}
    </section>
    <section className="panel p-5">
      {Array.from({ length: 5 }, (_, index) => <span key={index} className="skeleton mb-3 h-9 w-full" />)}
    </section>
  </div>;
}

export function RouteError({ error, retry, homeHref, homeLabel }: { error: unknown; retry: () => void; homeHref: string; homeLabel: string }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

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
