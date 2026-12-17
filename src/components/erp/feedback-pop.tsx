"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import "./feedback-pop.css";

type Tone = "success" | "danger" | "warning" | "info";
type Pop = { id: number; tone: Tone; text: string };

// Messages the pages already render after an action; the pop repeats them, it never invents one.
const MESSAGE = ".a2-alert, .info-banner, .form-error, .capp-toast, [role='alert'], [role='status']";
// Query keys that pages use to report the result of an action (filters and pagination are not results).
const RESULT_KEY = /^(erro|salvo|removido|ok|sucesso|baixa|contato|cobranca|atribuid|gestao|perda|promessa|boleto|acordo|proposta|meta|vazia|filtro_salvo|enviad|criad|atualizad|excluid|aprovad|recusad|cancelad|pago|confirmad|registrad|resultado|status)/;
/** True when the address reports the result of an action (filters and pagination alone do not pop). */
export const isResultQuery = (search: string) => [...new URLSearchParams(search).keys()].some((key) => RESULT_KEY.test(key));
const TITLES: Record<Tone, string> = { success: "Tudo certo", danger: "Não deu certo", warning: "Atenção", info: "Aviso" };

function toneOf(element: Element): Tone {
  const cls = element.className.toString();
  if (/is-danger|form-error|is-error/.test(cls) || element.getAttribute("role") === "alert") return "danger";
  if (/is-warning/.test(cls)) return "warning";
  if (/is-success|info-banner|capp-toast/.test(cls)) return "success";
  return /is-info/.test(cls) ? "info" : "success";
}

const readable = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
// Skip landmarks, live counters and pieces of chrome that also use role=status.
const isMessage = (element: Element) => {
  const text = readable(element);
  return text.length >= 6 && text.length <= 320 && !element.closest(".erp-bar, .erp-status, .erp-docs, nav, header, .feedback-pop, .admin-notice, .platform-notice, .preview-strip, [class*='preview'], [data-no-pop]");
};

export function FeedbackPop({ rootId = "conteudo" }: { rootId?: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [pops, setPops] = useState<Pop[]>([]);
  const seen = useRef(new Set<string>());
  const next = useRef(0);

  const show = useCallback((tone: Tone, text: string) => {
    const key = `${tone}:${text}`;
    if (seen.current.has(key)) return;
    seen.current.add(key);
    const id = ++next.current;
    setPops((list) => [...list.slice(-2), { id, tone, text }]);
    window.setTimeout(() => setPops((list) => list.filter((pop) => pop.id !== id)), tone === "danger" ? 8000 : 4800);
  }, []);

  // After an action reported in the address (?salvo=1, ?erro=...), pop its message.
  const search = params.toString();
  useEffect(() => {
    seen.current.clear();
    if (!isResultQuery(search)) return;
    const frame = requestAnimationFrame(() => {
      const root = document.getElementById(rootId);
      root?.querySelectorAll(MESSAGE).forEach((element) => { if (isMessage(element)) show(toneOf(element), readable(element)); });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname, search, show, rootId]);

  // Forms that answer in place (validation and action errors) pop the message they add.
  useEffect(() => {
    const root = document.getElementById(rootId);
    if (!root) return;
    const observer = new MutationObserver((records) => {
      for (const record of records) record.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        const found = node.matches(MESSAGE) ? [node] : [...node.querySelectorAll(MESSAGE)];
        found.filter((element) => element.closest("form, dialog, [data-pop]") && isMessage(element)).forEach((element) => show(toneOf(element), readable(element)));
      });
    });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname, show, rootId]);

  return <div className="feedback-pop" aria-live="polite" aria-atomic="false">
    {pops.map((pop) => <div key={pop.id} className={`feedback-pop-card is-${pop.tone}`} role={pop.tone === "danger" ? "alert" : "status"}>
      <span className="feedback-pop-icon" aria-hidden="true">
        {pop.tone === "success" ? <svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          : pop.tone === "danger" ? <svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17" /></svg>
          : pop.tone === "warning" ? <svg viewBox="0 0 24 24"><path d="M12 7v6M12 17h.01" /></svg>
          : <svg viewBox="0 0 24 24"><path d="M12 11v6M12 7h.01" /></svg>}
      </span>
      <span className="feedback-pop-text"><strong>{TITLES[pop.tone]}</strong><span>{pop.text}</span></span>
      <button type="button" className="feedback-pop-close" aria-label="Fechar aviso" onClick={() => setPops((list) => list.filter((item) => item.id !== pop.id))}>×</button>
      <i className="feedback-pop-timer" style={{ animationDuration: pop.tone === "danger" ? "8s" : "4.8s" }} />
    </div>)}
  </div>;
}
