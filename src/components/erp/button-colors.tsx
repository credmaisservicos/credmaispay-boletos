"use client";

import { useEffect } from "react";
import { buttonIntent } from "./button-intents";
import "./button-colors.css";

const BUTTONS = [".a2-button, .a2-tool, .button-primary, .button-secondary, .chronicle-button, .capp-button, .disclosure-button, summary.a2-button",
  // Page-specific buttons inside the content (e.g. row actions with their own class); tabs and switches keep their look.
  ":is(#conteudo, #conteudo-cliente) :is(button, a[class*='button'], a[class*='btn']):not([role='switch'], [role='tab'], [aria-current], [role='tablist'] *, [class*='-tabs'] *, [class*='-views'] *)"].join(", ");
const MONEY = /^-?\s?R\$\s?-?[\d.]+,\d{2}/;
const ZERO = /^-?\s?R\$\s?0,00$/;

/** Tags every button with data-intent (by its words) so the ERP palette colors it; runs again as screens change. */
export function ButtonColors() {
  useEffect(() => {
    const tag = (root: ParentNode) => root.querySelectorAll<HTMLElement>(BUTTONS).forEach((button) => {
      // Prototype buttons (.btn, operator panel) carry their own color classes.
      if (button.dataset.intentLocked || button.classList.contains("btn")) { delete button.dataset.intent; return; }
      // Shortcut hints (<kbd>A</kbd>Aprovar) are not part of the label.
      const words = [...button.childNodes].filter((node) => !(node instanceof HTMLElement && node.tagName === "KBD")).map((node) => node.textContent).join("").trim();
      const intent = buttonIntent(words || button.getAttribute("aria-label") || button.title || "");
      if (intent) button.dataset.intent = intent; else delete button.dataset.intent;
    });
    // Columns whose cells are mostly amounts in reais are marked data-num, so the ERP aligns them right.
    const tagMoney = (root: ParentNode) => root.querySelectorAll<HTMLTableElement>(":is(#conteudo, #conteudo-cliente) table").forEach((table) => {
      const rows = [...table.tBodies].flatMap((body) => [...body.rows]);
      const width = Math.max(0, ...rows.map((row) => row.cells.length));
      for (let index = 0; index < width; index += 1) {
        const cells = rows.map((row) => row.cells[index]).filter((cell): cell is HTMLTableCellElement => Boolean(cell?.textContent?.trim()));
        // Empty values ("—") do not count against an amount column.
        const valued = cells.filter((cell) => !/^[—–-]+(\s|$)/.test(cell.innerText.trim()));
        const money = valued.filter((cell) => MONEY.test(cell.innerText.trim())).length;
        const numeric = money > 0 && money / valued.length >= 0.6;
        for (const cell of [...cells, table.tHead?.rows[0]?.cells[index]]) if (cell && (cell.dataset.num !== undefined) !== numeric) { if (numeric) cell.dataset.num = ""; else delete cell.dataset.num; }
        // A zero amount means "nothing here": it fades so the real values in the column stand out.
        for (const cell of cells) {
          const zero = numeric && ZERO.test(cell.innerText.trim().split("\n")[0].trim());
          if ((cell.dataset.zero !== undefined) !== zero) { if (zero) cell.dataset.zero = ""; else delete cell.dataset.zero; }
        }
      }
    });
    const tagAll = (root: ParentNode) => { tag(root); tagMoney(root); };
    let frame = 0;
    let timer = 0;
    const observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => tagAll(document)); });
    // Tag only after React hydrated the streamed page: an attribute added earlier would differ from the server HTML.
    const start = () => { timer = window.setTimeout(() => { tagAll(document); observer.observe(document.body, { childList: true, subtree: true, characterData: true }); }, 400); };
    if (document.readyState === "complete") start(); else window.addEventListener("load", start, { once: true });
    return () => { window.removeEventListener("load", start); window.clearTimeout(timer); observer.disconnect(); cancelAnimationFrame(frame); };
  }, []);
  return null;
}
