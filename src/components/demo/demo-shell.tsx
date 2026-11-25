"use client";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { Activity, FileText, Home, WalletCards } from "lucide-react";

export function DemoShell({
  children, title, view, active, onReset, description,
}: {
  children: ReactNode;
  title: string;
  view: "operador" | "loja";
  active: "home" | "billing";
  onReset?: () => void;
  description?: string;
}) {
  return <main className="dashboard-shell">
    <div className="dashboard-frame">
      <aside className="app-sidebar demo-sidebar">
        <div className="sidebar-brand"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority /></div>
        <div className="sidebar-workspace"><span className="workspace-avatar">CP</span><span className="workspace-copy"><strong>{view === "operador" ? "CredMaisPay" : "Ótica Central"}</strong><small>{view === "operador" ? "Painel de operação" : "Unidade cadastrada"}</small></span></div>
        <nav className="sidebar-nav" aria-label="Navegação demonstrativa">
          <span className="sidebar-section-label">Área de trabalho</span>
          <Link className="rail-button" href="/demo" aria-current={active === "home" ? "page" : undefined}><Home size={17} /><span>Fila e propostas</span></Link>
          <Link className="rail-button" href="/demo#solicitacoes"><FileText size={17} /><span>Solicitações</span></Link>
          <Link className="rail-button" href="/demo/cobrancas" aria-current={active === "billing" ? "page" : undefined}><WalletCards size={17} /><span>Cobranças e carnê</span></Link>
          <span className="rail-spacer" />
          <span className="sidebar-section-label">Demonstração</span>
          <span className="rail-button sidebar-static-item"><Activity size={17} /><span>Dados fictícios locais</span></span>
        </nav>
        <div className="sidebar-account"><span className="sidebar-account-avatar">{view === "operador" ? "O" : "L"}</span><span><strong>{view === "operador" ? "Operador" : "Equipe da loja"}</strong><small>Prévia interativa</small></span></div>
      </aside>
      <div className="dashboard-main">
        {description && <p className="sr-only">{description}</p>}
        <header className="topbar">
          <Link href="/demo" className="mobile-brand" aria-label="CredMaisPay, início"><Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} /></Link>
          <div className="topbar-brand"><span className="topbar-caption">CredMaisPay</span><span className="topbar-divider" /><strong>{title}</strong></div>
          <div className="topbar-actions"><span className="preview-badge"><Activity size={13} aria-hidden /> Demonstração</span></div>
        </header>
        {onReset && <div className="no-print px-4 pt-3 text-right"><button className="button-secondary" type="button" onClick={onReset}>Reiniciar cenário</button></div>}
        {children}
      </div>
      <nav className="mobile-tabbar demo-mobile-tabbar" aria-label="Atalhos da demonstração">
        <Link href="/demo" aria-current={active === "home" ? "page" : undefined}><Home size={20} /><span>Fila</span></Link>
        <Link href="/demo/cobrancas" aria-current={active === "billing" ? "page" : undefined}><WalletCards size={20} /><span>Cobranças</span></Link>
      </nav>
    </div>
  </main>;
}
