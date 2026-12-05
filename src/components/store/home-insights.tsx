"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Insights = {
  canSell: boolean;
  monthToDateCents: number | null;
  lastMonthSameDayCents: number | null;
  birthdayCount: number | null;
  repurchaseCount: number | null;
};

export function StoreHomeInsights() {
  const [insights, setInsights] = useState<Insights | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/loja/home-insights", { cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : null)
      .then((data) => { if (data) setInsights(data as Insights); })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  if (!insights) return null;
  const previous = Number(insights.lastMonthSameDayCents ?? 0);
  const current = Number(insights.monthToDateCents ?? 0);
  const change = previous > 0 ? Math.round((current - previous) / previous * 100) : null;
  const salesDrop = insights.canSell && previous > 0 && current < previous * 0.6;

  return <div className="bento-notices">
    {change !== null && <p className={`st-change${change < 0 ? " is-down" : ""}`}>Vendas: {change > 0 ? "+" : change < 0 ? "−" : ""}{Math.abs(change)}% vs. os mesmos dias do mês passado</p>}
    {insights.birthdayCount !== null && insights.birthdayCount > 0 && <Link href="/loja/clientes?filtro=aniversario_hoje" className="info-banner home-forms-banner">{insights.birthdayCount} cliente(s) fazem aniversário hoje. <strong>Mandar parabéns</strong></Link>}
    {salesDrop && <Link href="/loja/recompra" className="info-banner home-forms-banner">As vendas deste mês estão abaixo do mesmo período do mês passado ({new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(current / 100)} contra {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(previous / 100)}). <strong>Ver clientes para nova compra</strong></Link>}
    {insights.repurchaseCount !== null && insights.repurchaseCount > 0 && <Link href="/loja/recompra" className="bento-row"><span>Prontos para nova compra <small>{insights.repurchaseCount} cliente(s) com bom histórico</small></span></Link>}
  </div>;
}
