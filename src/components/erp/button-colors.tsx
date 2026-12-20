"use client";

import { useEffect } from "react";
import { buttonIntent } from "./button-intents";
import "./button-colors.css";

const BUTTONS = [".a2-button, .a2-tool, .button-primary, .button-secondary, .chronicle-button, .capp-button, .disclosure-button, summary.a2-button",
  // Page-specific buttons inside the content (e.g. row actions with their own class); tabs and switches keep their look.
  ":is(#conteudo, #conteudo-cliente) :is(button, a[class*='button'], a[class*='btn']):not([role='switch'], [role='tab'], [aria-current], [role='tablist'] *, [class*='-tabs'] *, [class*='-views'] *)"].join(", ");

/** Tags every button with data-intent (by its words) so the ERP palette colors it; runs again as screens change. */
export function ButtonColors() {
  useEffect(() => {
    const tag = (root: ParentNode) => root.querySelectorAll<HTMLElement>(BUTTONS).forEach((button) => {
      if (button.dataset.intentLocked) return;
      // Shortcut hints (<kbd>A</kbd>Aprovar) are not part of the label.
      const words = [...button.childNodes].filter((node) => !(node instanceof HTMLElement && node.tagName === "KBD")).map((node) => node.textContent).join("").trim();
      const intent = buttonIntent(words || button.getAttribute("aria-label") || button.title || "");
      if (intent) button.dataset.intent = intent; else delete button.dataset.intent;
    });
    let frame = 0;
    let timer = 0;
    const observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => tag(document)); });
    // Tag only after React hydrated the streamed page: an attribute added earlier would differ from the server HTML.
    const start = () => { timer = window.setTimeout(() => { tag(document); observer.observe(document.body, { childList: true, subtree: true, characterData: true }); }, 400); };
    if (document.readyState === "complete") start(); else window.addEventListener("load", start, { once: true });
    return () => { window.removeEventListener("load", start); window.clearTimeout(timer); observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return null;
}
