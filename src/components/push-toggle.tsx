"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { removePushSubscription, savePushSubscription } from "@/app/actions/push";

type Area = "store" | "operator" | "customer";
type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy" | "error";

const worker = (area: Area) => area === "customer" ? { url: "/cliente-sw.js", scope: "/cliente" } : { url: "/painel-sw.js", scope: "/" };
const keyBytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));

/**
 * "Ativar avisos no celular": Web Push on this device, even with the app closed. Permission is asked only on click.
 * On iPhone, push works only in the app installed to the home screen (iOS 16.4+).
 */
export function PushToggle({ area, publicKey }: { area: Area; publicKey: string }) {
  const [state, setState] = useState<State>("loading");
  const customer = area === "customer";

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    let next: Promise<State>;
    if (ios && !standalone) next = Promise.resolve("ios-install");
    else if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) next = Promise.resolve("unsupported");
    else if (Notification.permission === "denied") next = Promise.resolve("denied");
    else next = navigator.serviceWorker.getRegistration(worker(area).scope)
      .then(async (registration) => (await registration?.pushManager.getSubscription()) ? "on" as const : "off" as const)
      .catch(() => "off" as const);
    let alive = true;
    next.then((value) => { if (alive) setState(value); });
    return () => { alive = false; };
  }, [area]);

  const enable = async () => {
    setState("busy");
    try {
      if (await Notification.requestPermission() !== "granted") { setState(Notification.permission === "denied" ? "denied" : "off"); return; }
      const { url, scope } = worker(area);
      await navigator.serviceWorker.register(url, { scope });
      const registration = await navigator.serviceWorker.ready;
      const subscription = (await registration.pushManager.getSubscription())
        ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      setState(await savePushSubscription(area, subscription.toJSON()) ? "on" : "error");
    } catch { setState("error"); }
  };

  const disable = async () => {
    setState("busy");
    try {
      const subscription = await (await navigator.serviceWorker.getRegistration(worker(area).scope))?.pushManager.getSubscription();
      if (subscription) { await removePushSubscription(area, subscription.endpoint); await subscription.unsubscribe(); }
      setState("off");
    } catch { setState("error"); }
  };

  if (state === "loading") return null;
  const hint = {
    "ios-install": "No iPhone, os avisos só funcionam no app instalado: toque em Compartilhar e em Adicionar à Tela de Início, abra o app por lá e ative aqui.",
    unsupported: "Este navegador não recebe avisos. Use o Chrome, o Edge ou o app instalado.",
    denied: "Os avisos estão bloqueados neste aparelho. Libere as notificações nas configurações do navegador e tente de novo.",
    error: "Não foi possível ativar agora. Tente de novo.",
    on: "Ativado neste aparelho. Você recebe avisos mesmo com o app fechado.",
    off: customer ? "Receba um aviso quando uma parcela estiver perto de vencer, mesmo com o app fechado." : "Receba avisos das solicitações mesmo com o painel fechado.",
    busy: "",
  }[state];
  const canToggle = state === "on" || state === "off" || state === "busy" || state === "error";
  const on = state === "on";
  return <div className={customer ? "capp-row" : "action-item"}>
    <span className={customer ? "capp-row-main" : "min-w-0"}><strong>{customer ? "Neste aparelho" : "Avisos no celular"}</strong><small>{hint}</small></span>
    {canToggle && <button type="button" className={customer ? "capp-button is-secondary" : "button-secondary"} disabled={state === "busy"} aria-pressed={on} onClick={on ? disable : enable}>
      {on ? <><BellOff size={16} /> Desativar</> : <><Bell size={16} /> Ativar avisos no celular</>}
    </button>}
  </div>;
}
