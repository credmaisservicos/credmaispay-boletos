"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect } from "react";
import { CircleAlert, RotateCcw } from "lucide-react";

/** Route loading screen: the logo mark breathing over a soft ring, shown only when loading takes a moment. */
export function PageLoading() {
  return <div className="brand-loading" aria-busy="true">
    <span className="brand-loading-mark"><Image src="/brand/app-icon-192.png" alt="" width={72} height={72} priority /></span>
    <span className="brand-loading-text" role="status" aria-live="polite">Carregando…</span>
  </div>;
}

export function PublicRouteError({ retry }: { retry: () => void }) {
  return <main className="portal-page">
    <section className="portal-card" role="alert">
      <h1>Não foi possível carregar esta página</h1>
      <p>Confira a conexão e tente abrir este mesmo link novamente.</p>
      <button type="button" className="button-primary" onClick={retry}><RotateCcw size={16} aria-hidden /> Tentar novamente</button>
    </section>
  </main>;
}

export function RouteError({ error, retry, homeHref, homeLabel, variant = "panel" }: { error: unknown; retry: () => void; homeHref: string; homeLabel: string; variant?: "panel" | "customer" | "store" }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  if (variant === "customer") return <section className="capp-card capp-route-error" role="alert">
    <h1>Não foi possível carregar esta tela</h1>
    <p className="capp-muted">Confira a internet e tente de novo. Sua sessão continua ativa. Se o problema continuar, fale com a CredMaisPay.</p>
    <button type="button" className="capp-button" onClick={() => retry()}><RotateCcw size={16} aria-hidden /> Tentar de novo</button>
    <Link href={homeHref} className="capp-button is-secondary">{homeLabel}</Link>
  </section>;
  if (variant === "store") return <div className="chronicle-page store-route-state">
    <section className="chronicle-widget" role="alert">
      <CircleAlert size={24} aria-hidden />
      <h1>Não foi possível carregar esta tela</h1>
      <p>Confira a conexão e tente novamente.</p>
      <div className="chronicle-header-actions">
        <button type="button" className="chronicle-button" data-primary onClick={retry}><RotateCcw size={16} aria-hidden /> Tentar novamente</button>
        <Link href={homeHref} className="chronicle-button">{homeLabel}</Link>
      </div>
    </section>
  </div>;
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
