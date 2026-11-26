"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type Widget = {
  render: (container: HTMLElement, options: {
    sitekey: string; action: string; size: "compact"; appearance: "interaction-only";
    callback: (token: string) => void; "expired-callback": () => void; "error-callback": () => void;
  }) => string;
  remove: (id: string) => void;
};

export function TurnstileChallenge({ siteKey, action, onToken }: {
  siteKey: string; action: "ficha" | "customer_login"; onToken: (token: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const widget = (window as Window & { turnstile?: Widget }).turnstile;
    if (!ready || !widget || !container.current) return;
    const id = widget.render(container.current, {
      sitekey: siteKey, action, size: "compact", appearance: "interaction-only",
      callback: token => { onToken(token); setUnavailable(false); },
      "expired-callback": () => onToken(""),
      "error-callback": () => { onToken(""); setUnavailable(true); },
    });
    return () => widget.remove(id);
  }, [action, onToken, ready, siteKey]);

  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" onReady={() => setReady(true)} onError={() => setUnavailable(true)} />
    <div ref={container} aria-label="Verificação contra robôs" />
    {unavailable && <p className="form-error" role="status">A verificação de segurança está indisponível. Recarregue a página para tentar novamente.</p>}
  </>;
}
