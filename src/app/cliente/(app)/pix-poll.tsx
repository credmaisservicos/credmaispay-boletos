"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const EVERY_MS = 12_000;
const FOR_MS = 15 * 60_000;

/** While a Pix is on screen, re-reads the page every 12 s (for 15 min) so a payment shows as "Pagamento recebido". */
export function PixPoll() {
  const router = useRouter();
  useEffect(() => {
    const until = Date.now() + FOR_MS;
    const timer = window.setInterval(() => {
      if (Date.now() > until) window.clearInterval(timer);
      else if (document.visibilityState === "visible" && navigator.onLine) router.refresh();
    }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [router]);
  return <p className="capp-pay-hint" role="status">Aguardando o pagamento. Esta tela atualiza sozinha quando o Pix for recebido.</p>;
}
