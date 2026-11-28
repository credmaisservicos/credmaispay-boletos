"use client";

import { useEffect, useState } from "react";
import { CopyButton } from "@/components/copy-button";
import { PixQr } from "@/components/billing/pix-qr";
import { formatDateTime } from "@/lib/ui/labels";
import { PixPoll } from "./pix-poll";

/** Expiration changes the available action, never the recorded payment status. */
export function PixCode({ copyPaste, expiresAt, item, poll, regenerate }: {
  copyPaste: string; expiresAt: string; item: string; poll: boolean; regenerate?: () => void;
}) {
  const deadline = Date.parse(expiresAt);
  const [expired, setExpired] = useState(() => !Number.isFinite(deadline) || deadline <= Date.now());
  useEffect(() => {
    const check = () => setExpired(!Number.isFinite(deadline) || deadline <= Date.now());
    const timer = window.setInterval(check, 1_000);
    document.addEventListener("visibilitychange", check);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [deadline]);
  return <>
    {expired ? <>
      <p className="capp-pay-note" role="status">Este Pix expirou. Se já pagou, verifique o recebimento antes de gerar outro código.</p>
      {regenerate ? <button type="button" className="capp-button" onClick={regenerate}>Gerar novo Pix</button> : <p>Peça a reemissão da entrada à loja ou ao Atendimento.</p>}
    </> : <>
      <div className="capp-pay-actions"><CopyButton value={copyPaste} label="Copiar Pix copia e cola" className="capp-button" remember={item} /></div>
      <p className="capp-pay-hint">No mesmo celular, copie o código e cole em Pix › Pix copia e cola no app do banco. Válido até {formatDateTime(expiresAt)}.</p>
      <details className="capp-details"><summary className="disclosure-button">Mostrar QR code para outro aparelho</summary><PixQr value={copyPaste} /></details>
    </>}
    <PixPoll automatic={poll} />
  </>;
}
