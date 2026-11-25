"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

const START_EVENT = "cmp-store-tour-start";

type Step = { title: string; text: string; targets: string[]; sell?: boolean };

const STEPS: Step[] = [
  { title: "Conheça o painel da loja", text: "Veja onde ficam as tarefas do dia a dia. Você pode fechar o tour e voltar pela Ajuda quando precisar.", targets: [] },
  { title: "Encontre as tarefas da loja", text: "Balcão, Vendas e Clientes são os atalhos principais. No celular, toque em Mais para abrir as outras áreas.", targets: ['.sidebar-nav a[href="/loja/solicitacoes"]', ".mobile-tabbar"] },
  { title: "Nova solicitação", text: "Comece em Início ou Solicitações. Preencha os dados do cliente, anexe os documentos e envie para análise.", targets: ['.store-home .ob-acts a[href="/loja/solicitacoes/nova"]', ".store-topbar-cta", ".sidebar-cta"], sell: true },
  { title: "Simular parcelas", text: "Mostre as parcelas ao cliente antes de preencher a ficha. Abra o menu e procure Simular parcelas no Balcão.", targets: ['.sidebar-nav a[href="/loja/simulador"]'] },
  { title: "Ajuda desta tela", text: "Em qualquer tela, o botão Ajuda abre o guia daquela tela no tutorial.", targets: [".store-help-fab"] },
  { title: "Guia de uso", text: "Em Minha loja, abra Ajuda e suporte para encontrar o Guia de uso. Você também pode reiniciar este tour na Ajuda.", targets: ['.sidebar-nav a[href="/loja/tutorial"]', ".sidebar-nav .store-nav-group:last-of-type > summary"] },
];

/** Opens the optional tour from the help page. */
export function RestartTourButton({ className = "ob-btn" }: { className?: string }) {
  return <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(START_EVENT))}>Fazer tour do painel</button>;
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
 * Guided tour from Help, with focus kept in a dialog and a ring around the highlighted control.
 */
export function StoreTour({ canSell }: { canSell: boolean }) {
  const steps = STEPS.filter((step) => !step.sell || canSell);
  const [index, setIndex] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const start = () => { returnFocus.current = document.activeElement as HTMLElement | null; setIndex(0); };
    window.addEventListener(START_EVENT, start);
    return () => window.removeEventListener(START_EVENT, start);
  }, []);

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
