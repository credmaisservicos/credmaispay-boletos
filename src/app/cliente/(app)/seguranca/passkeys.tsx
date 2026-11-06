"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fingerprint, LoaderCircle } from "lucide-react";

const device = () => { const agent = navigator.userAgent; return /iphone|ipad/i.test(agent) ? "iPhone / iPad" : /android/i.test(agent) ? "Android" : /windows/i.test(agent) ? "Windows" : /mac/i.test(agent) ? "Mac" : "Aparelho"; };

/** Turns on sign-in with the phone's fingerprint or face unlock (passkey) for this customer. */
export function EnablePasskey() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function enable() {
    if (typeof globalThis.PublicKeyCredential !== "function") { setMessage("Este aparelho ou navegador não aceita entrar com biometria."); return; }
    setBusy(true); setMessage("");
    try {
      const [{ startRegistration }, options] = await Promise.all([
        import("@simplewebauthn/browser"),
        fetch("/api/cliente/biometria/registro", { cache: "no-store" }).then((response) => response.json()),
      ]);
      if (options.error) throw new Error(options.error);
      const response = await startRegistration({ optionsJSON: options });
      const saved = await (await fetch("/api/cliente/biometria/registro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ response, device: device() }) })).json();
      if (!saved.ok) throw new Error(saved.error);
      router.refresh();
      setMessage("Pronto! Da próxima vez, toque em “Entrar com biometria”.");
    } catch (error) {
      setMessage(error instanceof Error && error.name === "NotAllowedError" ? "Cancelado." : error instanceof Error && error.message === "too_many" ? "Você já tem 5 aparelhos com biometria. Remova um antes." : "Não foi possível ativar agora.");
    } finally { setBusy(false); }
  }
  return <>
    <button className="capp-button" type="button" onClick={enable} disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : <Fingerprint size={16} />} Ativar neste aparelho</button>
    {message && <p className="capp-muted" role="status">{message}</p>}
  </>;
}
