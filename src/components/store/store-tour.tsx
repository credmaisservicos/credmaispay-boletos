"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";

const START_EVENT = "cmp-store-tour-start";

type Step = { title: string; text: string; targets: string[]; sell?: boolean };

const STEPS: Step[] = [
  { title: "Conheça o painel da loja", text: "Veja onde ficam as tarefas do dia a dia. Você pode fechar o tour e voltar pela Ajuda quando precisar.", targets: [] },
  { title: "Encontre as tarefas da loja", text: "Use o menu para abrir as áreas disponíveis para seu acesso. No celular, toque em Mais para abrir o menu completo.", targets: ['.sidebar-nav a[href="/loja"]', ".mobile-tabbar", ".mobile-menu-button"] },
  { title: "Nova solicitação", text: "Use este atalho para preencher os dados do cliente, anexar documentos e solicitar a análise.", targets: ['.store-home a[href="/loja/solicitacoes/nova"]', '.ls-help-shortcuts a[href="/loja/solicitacoes/nova"]', ".store-topbar-cta", ".sidebar-cta"], sell: true },
  { title: "Simular parcelas", text: "Confira as parcelas com o cliente antes de abrir uma solicitação.", targets: ['.ls-help-shortcuts a[href="/loja/simulador"]', '.sidebar-nav a[href="/loja/simulador"]'], sell: true },
  { title: "Central de ajuda", text: "Quando tiver uma dúvida, procure um guia da tela, abra o tutorial, o treinamento ou o suporte.", targets: ["#help-search", ".store-help-fab"] },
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
 * Guided tour of the store's panel, with focus kept in a dialog and a ring around the highlighted control.
 */
export function StoreTour({ canSell, scope, autoOpen = false }: { canSell: boolean; scope?: string; autoOpen?: boolean }) {
  const [steps, setSteps] = useState<Step[]>([]);
  const [index, setIndex] = useState<number | null>(null);
  const [box, setBox] = useState<DOMRect | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const next = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const key = scope ? `cmp-store-tour:${scope}` : null;
    const availableSteps = () => STEPS.filter(step => (!step.sell || canSell) && (step.targets.length === 0 || findTarget(step.targets)));
    const remember = () => {
      if (!key) return false;
      try {
        if (window.localStorage.getItem(key) === "shown") return false;
        window.localStorage.setItem(key, "shown");
        return true;
      } catch { return false; }
    };
    const start = (available: Step[]) => {
      returnFocus.current = document.activeElement as HTMLElement | null;
      setSteps(available);
      setIndex(0);
    };
    const manual = () => { remember(); start(availableSteps()); };
    window.addEventListener(START_EVENT, manual);

    let observer: MutationObserver | undefined;
    let frame: number | undefined;
    if (autoOpen && key) {
      const automatically = () => {
        if (!document.querySelector("#conteudo .store-home") || document.querySelector('dialog[open], [aria-modal="true"]')) return;
        const available = availableSteps();
        if (available.length < 2) return;
        observer?.disconnect();
        if (remember()) start(available);
      };
      observer = new MutationObserver(automatically);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "inert"] });
      frame = requestAnimationFrame(automatically);
    }
    return () => {
      window.removeEventListener(START_EVENT, manual);
      observer?.disconnect();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [autoOpen, canSell, scope]);

  const step = index === null ? null : steps[Math.min(index, steps.length - 1)];
  useEffect(() => {
    if (!step) return;
    if (dialog.current && !dialog.current.open) { dialog.current.showModal(); next.current?.focus(); }
    findTarget(step.targets)?.scrollIntoView({ block: "nearest", behavior: "instant" });
    const place = () => {
      const bounds = findTarget(step.targets)?.getBoundingClientRect();
      setBox(bounds && bounds.bottom > 0 && bounds.top < window.innerHeight ? bounds : null);
    };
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
