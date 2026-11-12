"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { usePathname } from "next/navigation";

// UI preference only (no account or customer data): the tour was seen in this browser.
const SEEN_KEY = "cmp-store-tour-seen";
const START_EVENT = "cmp-store-tour-start";

type Step = { title: string; text: string; targets: string[]; sell?: boolean };

const STEPS: Step[] = [
  { title: "Boas-vindas ao painel da loja", text: "Em um minuto mostramos onde ficam as tarefas do dia a dia. Você pode pular agora e refazer o tour depois em Ajuda.", targets: [] },
  { title: "O menu em blocos", text: "As telas ficam em blocos como Vender, Clientes e Loja. Clique no nome do bloco para abrir as telas dele. No celular, use a barra de baixo e o botão Mais.", targets: [".sidebar-nav .store-nav-group > summary", ".mobile-tabbar"] },
  { title: "Nova solicitação", text: "Comece aqui uma venda no crediário: dados do cliente, documentos e envio para a análise da CredMaisPay.", targets: [".store-topbar-cta", ".sidebar-cta", '.mobile-tabbar a[href="/loja/solicitacoes/nova"]'], sell: true },
  { title: "Simular parcelas", text: "Mostre as parcelas ao cliente antes de preencher a ficha, sem CPF nem documentos. No celular, fica no menu Mais, em Vender.", targets: ['.sidebar-nav a[href="/loja/simulador"]'] },
  { title: "Ajuda desta tela", text: "Em qualquer tela, o botão Ajuda abre o guia daquela tela no tutorial.", targets: [".store-help-fab"] },
  { title: "Tutorial", text: "Em Loja, Ajuda e suporte, o Tutorial tem guias passo a passo de cada tela, com busca. Para ver este tour de novo, use Fazer o tour de novo na Ajuda.", targets: ['.sidebar-nav a[href="/loja/tutorial"]', ".sidebar-nav .store-nav-group:last-of-type > summary"] },
];

/** Asks the shell's tour to start (used by "Fazer o tour de novo" on /loja/ajuda). */
export function RestartTourButton({ className = "ob-btn" }: { className?: string }) {
  return <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(START_EVENT))}>Fazer o tour de novo</button>;
}

/** The first element that is on screen and reachable (closed mobile drawers are inert or off screen). */
function findTarget(selectors: string[]) {
  for (const selector of selectors) {
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      const box = element.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && box.right > 0 && box.left < window.innerWidth && !element.closest("[inert]")) return element;
    }
  }
  return null;
}

/**
 * Guided tour on the store's first visit to the home page: a modal dialog (focus kept inside, Escape skips)
 * with a ring around each highlighted control. Shown once per browser; restartable from the help page.
 */
export function StoreTour({ canSell }: { canSell: boolean }) {
  const pathname = usePathname();
  const steps = STEPS.filter((step) => !step.sell || canSell);
  const [index, setIndex] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const start = () => { returnFocus.current = document.activeElement as HTMLElement | null; setIndex(0); };
    window.addEventListener(START_EVENT, start);
    let seen = true;
    try { seen = localStorage.getItem(SEEN_KEY) === "1"; } catch { /* storage blocked: never auto-start */ }
    // Waits for the page to settle so the highlighted controls are in place.
    const timer = !seen && pathname === "/loja" ? window.setTimeout(start, 600) : undefined;
    return () => { window.removeEventListener(START_EVENT, start); window.clearTimeout(timer); };
  }, [pathname]);

  const step = index === null ? null : steps[Math.min(index, steps.length - 1)];
  useEffect(() => {
    if (!step) return;
    if (dialog.current && !dialog.current.open) { dialog.current.showModal(); next.current?.focus(); }
    const target = findTarget(step.targets);
    target?.scrollIntoView({ block: "nearest" });
    const place = () => setBox(target ? target.getBoundingClientRect() : null);
    const frame = requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [step]);

  if (!step || index === null) return null;
  const finish = () => {
    try { localStorage.setItem(SEEN_KEY, "1"); } catch { /* the tour just shows again next time */ }
    if (dialog.current?.open) dialog.current.close();
    setIndex(null);
    setBox(null);
    returnFocus.current?.focus?.();
  };
  const last = index >= steps.length - 1;
  const gap = 12;
  const card: CSSProperties = box
    ? (box.bottom + 220 < window.innerHeight ? { top: box.bottom + gap } : { bottom: Math.max(gap, window.innerHeight - box.top + gap) })
    : { top: "50%", transform: "translate(-50%, -50%)", left: "50%" };
  if (box) card.left = Math.min(Math.max(16, box.left), Math.max(16, window.innerWidth - 376));

  return <dialog ref={dialog} className={`st-tour${box ? "" : " is-center"}`} aria-labelledby="st-tour-title" aria-describedby="st-tour-text" onClose={finish}>
    {box && <span className="st-tour-ring" aria-hidden style={{ top: box.top - 6, left: box.left - 6, width: box.width + 12, height: box.height + 12 }} />}
    <div className="st-tour-card" style={card}>
      <p className="st-tour-count">Passo {index + 1} de {steps.length}</p>
      <h2 id="st-tour-title">{step.title}</h2>
      <p id="st-tour-text">{step.text}</p>
      <div className="st-tour-actions">
        <button type="button" className="ob-btn" onClick={finish}>{last ? "Fechar" : "Pular tour"}</button>
        <span>
          {index > 0 && <button type="button" className="ob-btn" onClick={() => setIndex(index - 1)}>Voltar</button>}
          <button type="button" className="ob-btn is-dark" ref={next} onClick={() => (last ? finish() : setIndex(index + 1))}>{last ? "Concluir" : "Próximo"}</button>
        </span>
      </div>
    </div>
  </dialog>;
}
