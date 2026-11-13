"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

/** Play Store TWA/WebView wrappers and installed PWAs must never offer to install again. */
function runsAsInstalledApp() {
  return ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].some((mode) => window.matchMedia(`(display-mode: ${mode})`).matches)
    || (navigator as Navigator & { standalone?: boolean }).standalone === true
    || document.referrer.startsWith("android-app://")
    || /Android.*; wv\)/i.test(navigator.userAgent)
    || Boolean((window as Window & { Capacitor?: { isNativePlatform?: () => boolean }; cordova?: unknown }).Capacitor?.isNativePlatform?.())
    || Boolean((window as Window & { cordova?: unknown }).cordova);
}

/**
 * "Instalar app" button. Android/Chrome/Edge use the browser's install prompt; on iPhone (Safari has
 * no prompt) it shows how to add the app to the home screen. Hidden once the app is installed.
 */
export function InstallApp({ variant = "card", title = "Instale o app CredMaisPay", text = "Acesse suas parcelas e boletos direto da tela inicial do celular." }: { variant?: "card" | "compact"; title?: string; text?: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [mode, setMode] = useState<"hidden" | "prompt" | "ios">("hidden");
  const [help, setHelp] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  // Modal sheet: focus goes in, Tab stays inside, Escape closes and focus returns to the button that opened it.
  useEffect(() => {
    if (!help) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () => [...(sheet.current?.querySelectorAll<HTMLElement>("button") ?? [])];
    focusables().at(-1)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setHelp(false); return; }
      if (event.key !== "Tab") return;
      const items = focusables(), first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); opener?.focus?.(); };
  }, [help]);

  useEffect(() => {
    if ("serviceWorker" in navigator && location.pathname.startsWith("/cliente")) navigator.serviceWorker.register("/cliente-sw.js", { scope: "/cliente" }).catch(() => undefined);
    // Store panel: the push-only worker (no fetch handler, nothing cached), so authenticated pages never go offline.
    else if ("serviceWorker" in navigator && location.pathname.startsWith("/loja")) navigator.serviceWorker.register("/painel-sw.js", { scope: "/" }).catch(() => undefined);
    if (runsAsInstalledApp()) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const timer = ios ? window.setTimeout(() => { if (!runsAsInstalledApp()) setMode("ios"); }, 0) : undefined;
    const onInstalled = () => { setMode("hidden"); setPrompt(null); setHelp(false); };
    const onPrompt = (event: Event) => { event.preventDefault(); if (runsAsInstalledApp()) { onInstalled(); return; } setPrompt(event as InstallPrompt); setMode("prompt"); };
    const displayModes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].map((mode) => window.matchMedia(`(display-mode: ${mode})`));
    const onDisplayMode = () => { if (runsAsInstalledApp()) onInstalled(); };
    displayModes.forEach((mode) => mode.addEventListener("change", onDisplayMode));
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.clearTimeout(timer); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); displayModes.forEach((mode) => mode.removeEventListener("change", onDisplayMode)); };
  }, []);

  if (mode === "hidden") return null;
  const install = async () => {
    if (runsAsInstalledApp()) { setMode("hidden"); setHelp(false); return; }
    if (mode === "ios") { setHelp(true); return; }
    if (!prompt) return;
    // The event works once: dismissed or not, the invite hides until the browser fires a new beforeinstallprompt.
    setPrompt(null); setMode("hidden");
    await prompt.prompt().catch(() => undefined);
  };

  return <>
    {variant === "compact"
      ? <button type="button" className="capp-install-chip" onClick={install}><Download size={15} /> Instalar app</button>
      : <section className="capp-install">
        <Image src="/brand/app-icon-192.png" alt="" width={48} height={48} />
        <div><strong>{title}</strong><small>{text}</small></div>
        <button type="button" onClick={install}><Download size={16} /> Instalar</button>
      </section>}
    {help && <div ref={sheet} className="capp-sheet" role="dialog" aria-modal="true" aria-label="Como instalar no iPhone" onClick={() => setHelp(false)}>
      <div className="capp-sheet-body" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="capp-sheet-close" aria-label="Fechar" onClick={() => setHelp(false)}><X size={18} /></button>
        <h2>Instalar no iPhone</h2>
        <ol>
          <li><span><Share size={18} /></span>No Safari, toque em <strong>Compartilhar</strong> na barra de baixo.</li>
          <li><span><SquarePlus size={18} /></span>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
          <li><span><Download size={18} /></span>Toque em <strong>Adicionar</strong>. O ícone da CredMaisPay aparece na sua tela.</li>
        </ol>
        <button type="button" className="capp-button" onClick={() => setHelp(false)}>Entendi</button>
      </div>
    </div>}
  </>;
}
