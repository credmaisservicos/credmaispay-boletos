"use client";

import { useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Eraser, LoaderCircle, PenLine } from "lucide-react";
import { registerCounterSignature } from "@/app/actions/wave6";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { hasSignatureInk, movedEnoughToSign } from "@/lib/signature/ink";

/** The customer signs with the finger on the store's tablet or phone; the PNG goes to the store's private folder. */
export function SignaturePad({ saleId, storeId, defaultName }: { saleId: string; storeId: string; defaultName: string }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const [skipped, setSkipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const point = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * (event.currentTarget.width / rect.width), y: (event.clientY - rect.top) * (event.currentTarget.height / rect.height) };
  };
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = true;
    const { x, y } = point(event);
    lastPoint.current = { x, y };
    context.lineWidth = 3; context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = "#111";
    context.beginPath(); context.moveTo(x, y);
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = event.currentTarget.getContext("2d");
    if (!context) return;
    const { x, y } = point(event);
    const current = { x, y };
    if (!lastPoint.current || !movedEnoughToSign(lastPoint.current, current)) return;
    context.lineTo(x, y); context.stroke();
    lastPoint.current = current;
  };
  const end = () => { drawing.current = false; lastPoint.current = null; };
  const clear = () => { const element = canvas.current; element?.getContext("2d")?.clearRect(0, 0, element.width, element.height); end(); };

  async function save(name: string) {
    const element = canvas.current;
    const pixels = element?.getContext("2d")?.getImageData(0, 0, element.width, element.height).data;
    if (!element || !hasSignatureInk(pixels)) { setMessage("Peça ao cliente para desenhar a assinatura no quadro."); return; }
    if (name.trim().length < 3) { setMessage("Informe o nome de quem assinou."); return; }
    const client = createSupabaseBrowserClient();
    if (!client) { setMessage("Envio indisponível."); return; }
    setBusy(true); setMessage("");
    try {
      const blob = await new Promise<Blob | null>((resolve) => element.toBlob(resolve, "image/png"));
      if (!blob) { setMessage("Não foi possível gerar a imagem."); return; }
      const path = `${storeId}/${saleId}.png`;
      const { error } = await client.storage.from("counter-signatures").upload(path, blob, { contentType: "image/png", upsert: false });
      // A file left by an earlier attempt whose registration failed is reused (the store can't overwrite or delete it).
      if (error && !/exist/i.test(error.message)) { setMessage("Não foi possível enviar a assinatura."); return; }
      const result = await registerCounterSignature(saleId, path, name);
      if (!result.ok) { setMessage("Não foi possível registrar a assinatura."); return; }
      router.refresh();
    } catch {
      setMessage("Falha ao salvar. Tente novamente; o desenho no quadro foi preservado.");
    } finally {
      setBusy(false);
    }
  }

  if (skipped) return <p className="form-help" role="status">Assinatura manuscrita ignorada. O aceite digital do contrato continua disponível no app.</p>;

  return <form className="decision-form" onSubmit={(event) => { event.preventDefault(); void save(String(new FormData(event.currentTarget).get("signer_name") ?? "")); }}>
    <p id={`signature-help-${saleId}`} className="form-help">Opcional. O cliente assina com o dedo no celular ou tablet. Para teclado, pule esta evidência; o aceite digital do contrato continua disponível no app.</p>
    <canvas ref={canvas} width={600} height={200} className="signature-canvas" aria-label="Quadro visual para assinatura manuscrita opcional" aria-describedby={`signature-help-${saleId}`}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end} />
    <div className="form-field"><label htmlFor={`signer-${saleId}`}>Nome de quem assinou</label><input id={`signer-${saleId}`} name="signer_name" defaultValue={defaultName} required minLength={3} maxLength={120} /></div>
    {message && <p className="form-error" role="alert">{message}</p>}
    <div className="inline-actions">
      <button className="button-secondary" type="button" onClick={clear}><Eraser size={14} /> Limpar</button>
      <button className="button-secondary" type="button" onClick={() => setSkipped(true)}>Pular assinatura manuscrita</button>
      <button className="button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle size={14} className="spin" /> : <PenLine size={14} />} Salvar assinatura</button>
    </div>
  </form>;
}
