"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 12_000;
const FOR_MS = 15 * 60_000;

/** Reads payment state only; returning from the bank starts another bounded polling window. */
export function PixPoll({ automatic = true }: { automatic?: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [status, setStatus] = useState<"active" | "paused" | "offline">(automatic ? "active" : "paused");
  const verify = useRef<() => void>(() => {});
  useEffect(() => {
    let until = Date.now() + FOR_MS;
    let lastRead = 0;
    const read = () => {
      if (!navigator.onLine) { setStatus("offline"); return; }
      if (document.visibilityState !== "visible" || Date.now() - lastRead < 1_000) return;
      lastRead = Date.now();
      startTransition(() => router.refresh());
    };
    const resume = () => {
      if (document.visibilityState !== "visible") return;
      until = Date.now() + FOR_MS;
      setStatus(navigator.onLine ? (automatic ? "active" : "paused") : "offline");
      read();
    };
    const offline = () => setStatus("offline");
    verify.current = resume;
    const initial = window.setTimeout(() => { if (!navigator.onLine) offline(); }, 0);
    const timer = automatic ? window.setInterval(() => {
      if (Date.now() >= until) setStatus("paused");
      else read();
    }, EVERY_MS) : undefined;
    if (automatic) {
      window.addEventListener("online", resume);
      document.addEventListener("visibilitychange", resume);
    }
    window.addEventListener("offline", offline);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", resume);
      verify.current = () => {};
    };
  }, [automatic, router]);
  return <div className="capp-pix-status">
    <p className="capp-pay-hint" role="status">{pending ? "Consultando o pagamento…" : status === "offline"
      ? "Sem conexão. O recebimento ainda não foi confirmado. Reconecte para verificar."
      : status === "active" ? "Aguardando confirmação. Consultamos por até 15 minutos e retomamos quando você volta ao app."
        : "Consulta automática pausada. Verifique se o pagamento já foi recebido."}</p>
    <button type="button" className="capp-button is-secondary" onClick={() => verify.current()} disabled={pending}>Verificar pagamento</button>
  </div>;
}
