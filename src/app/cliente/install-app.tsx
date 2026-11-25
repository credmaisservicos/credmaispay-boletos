"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Share, SquarePlus, X } from "lucide-react";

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
 * "Instalar app" button. Use the native browser prompt when available, with manual instructions as fallback.
 */
export function InstallApp({ variant = "card", title = "Instale o app CredMaisPay", text = "Acesse suas parcelas e boletos direto da tela inicial do celular.", setupPage = false }: { variant?: "card" | "compact"; title?: string; text?: string; setupPage?: boolean }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);
  const [mode, setMode] = useState<"hidden" | "prompt" | "ios" | "desktop" | "installed">("hidden");
  const [help, setHelp] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);

  // Modal sheet: focus goes in, Tab stays inside, Escape closes and focus returns to the button that opened it.
  useEffect(() => {
    if (!help) return;
    const opener = document.activeElement as HTMLElement | null;
    const focusables = () => [...(sheet.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? [])];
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
    if (runsAsInstalledApp()) {
      if (!setupPage) return;
      const timer = window.setTimeout(() => setMode("installed"), 0);
      return () => window.clearTimeout(timer);
    }
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const desktop = !ios && !/android/i.test(navigator.userAgent);
    const timer = ios || (desktop && !setupPage) ? window.setTimeout(() => { if (!runsAsInstalledApp()) setMode(ios ? "ios" : "desktop"); }, ios ? 0 : 900) : undefined;
    const onInstalled = () => { window.clearTimeout(timer); setMode(setupPage ? "installed" : "hidden"); setPrompt(null); setHelp(false); };
    const onPrompt = (event: Event) => { event.preventDefault(); window.clearTimeout(timer); if (runsAsInstalledApp()) { onInstalled(); return; } setPrompt(event as InstallPrompt); setMode("prompt"); };
    const displayModes = ["standalone", "fullscreen", "minimal-ui", "window-controls-overlay"].map((mode) => window.matchMedia(`(display-mode: ${mode})`));
    const onDisplayMode = () => { if (runsAsInstalledApp()) onInstalled(); };
    displayModes.forEach((mode) => mode.addEventListener("change", onDisplayMode));
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.clearTimeout(timer); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); displayModes.forEach((mode) => mode.removeEventListener("change", onDisplayMode)); };
  }, [setupPage]);

  if (mode === "hidden") return null;
  if (mode === "installed") return <p className="auth-notice" role="status">Já instalado neste dispositivo.</p>;
  const install = async () => {
    if (runsAsInstalledApp()) { setMode(setupPage ? "installed" : "hidden"); setHelp(false); return; }
    if (mode === "ios" || mode === "desktop" || !prompt) { setHelp(true); return; }
    setPrompt(null); setMode("hidden");
    await prompt.prompt().catch(() => undefined);
    const choice = await prompt.userChoice.catch(() => ({ outcome: "dismissed" as const }));
    if (choice.outcome !== "accepted" && !runsAsInstalledApp()) setMode(setupPage || /android/i.test(navigator.userAgent) ? "hidden" : "desktop");
  };

  return <>
    {variant === "compact"
      ? <button type="button" className="capp-install-chip" onClick={install} aria-haspopup="dialog"><Download size={15} /> Instalar app</button>
      : <section className="capp-install">
        <Image src="/brand/app-icon-192.png" alt="" width={48} height={48} />
        <div><strong>{title}</strong><small>{text}</small></div>
        <button type="button" onClick={install} aria-haspopup="dialog"><Download size={16} /> Instalar</button>
      </section>}
    {help && <div ref={sheet} className="capp-sheet" role="dialog" aria-modal="true" aria-label={mode === "ios" ? "Como instalar no iPhone" : "Como instalar no computador"} onClick={() => setHelp(false)}>
      <div className="capp-sheet-body" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="capp-sheet-close" aria-label="Fechar" onClick={() => setHelp(false)}><X size={18} /></button>
        {mode === "ios" ? <>
          <h2>Instalar no iPhone</h2>
          <ol>
            <li><span><Share size={18} /></span>No Safari, toque em <strong>Compartilhar</strong> na barra de baixo.</li>
            <li><span><SquarePlus size={18} /></span>Escolha <strong>Adicionar à Tela de Início</strong>.</li>
            <li><span><Download size={18} /></span>Toque em <strong>Adicionar</strong>. O ícone da CredMaisPay aparece na sua tela.</li>
          </ol>
        </> : <>
          <h2>Instalar no computador</h2>
          <div className="capp-install-guides">
            <section>
              <h3>Google Chrome</h3>
              <ol>
                <li><span>1</span>Abra o menu do Chrome.</li>
                <li><span>2</span>Escolha <strong>Transmitir, salvar e compartilhar</strong> e depois <strong>Instalar página como app</strong>.</li>
                <li><span>3</span>Confirme em <strong>Instalar</strong>.</li>
              </ol>
              <a href="https://support.google.com/chrome/answer/9658361?hl=pt-BR" target="_blank" rel="noreferrer">Ajuda oficial do Chrome <ExternalLink size={14} /></a>
            </section>
            <section>
              <h3>Microsoft Edge</h3>
              <ol>
                <li><span>1</span>Abra <strong>Configurações e mais</strong>.</li>
                <li><span>2</span>Escolha <strong>Mais ferramentas</strong>, <strong>Aplicativos</strong> e <strong>Instalar este site como um aplicativo</strong>.</li>
                <li><span>3</span>Confirme em <strong>Instalar</strong>.</li>
              </ol>
              <a href="https://support.microsoft.com/pt-br/edge/instalar-gerenciar-ou-desinstalar-aplicativos-no-microsoft-edge" target="_blank" rel="noreferrer">Ajuda oficial do Edge <ExternalLink size={14} /></a>
            </section>
          </div>
        </>}
        <button type="button" className="capp-button" onClick={() => setHelp(false)}>Entendi</button>
      </div>
    </div>}
  </>;
}
