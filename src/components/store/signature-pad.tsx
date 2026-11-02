"use client";

import { useRef, useState, type PointerEvent } from "react";
import { useRouter } from "next/navigation";
import { Eraser, LoaderCircle, PenLine } from "lucide-react";
import { registerCounterSignature } from "@/app/actions/wave6";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/** The customer signs with the finger on the store's tablet or phone; the PNG goes to the store's private folder. */
export function SignaturePad({ saleId, storeId, defaultName }: { saleId: string; storeId: string; defaultName: string }) {
  const router = useRouter();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [strokes, setStrokes] = useState(0);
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
    context.lineWidth = 3; context.lineCap = "round"; context.lineJoin = "round"; context.strokeStyle = "#111";
    context.beginPath(); context.moveTo(x, y);
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const context = event.currentTarget.getContext("2d");
    const { x, y } = point(event);
    context?.lineTo(x, y); context?.stroke();
  };
  const end = () => { if (drawing.current) setStrokes((value) => value + 1); drawing.current = false; };
  const clear = () => { const element = canvas.current; element?.getContext("2d")?.clearRect(0, 0, element.width, element.height); setStrokes(0); };

  async function save(name: string) {
    const element = canvas.current;
    if (!element || strokes < 1) { setMessage("Peça ao cliente para assinar no quadro."); return; }
    if (name.trim().length < 3) { setMessage("Informe o nome de quem assinou."); return; }
    const client = createSupabaseBrowserClient();
    if (!client) { setMessage("Envio indisponível."); return; }
    setBusy(true); setMessage("");
    const blob = await new Promise<Blob | null>((resolve) => element.toBlob(resolve, "image/png"));
    if (!blob) { setBusy(false); setMessage("Não foi possível gerar a imagem."); return; }
    const path = `${storeId}/${saleId}.png`;
    const { error } = await client.storage.from("counter-signatures").upload(path, blob, { contentType: "image/png", upsert: false });
    // A file left by an earlier attempt whose registration failed is reused (the store can't overwrite or delete it).
    if (error && !/exist/i.test(error.message)) { setBusy(false); setMessage("Não foi possível enviar a assinatura."); return; }
    const result = await registerCounterSignature(saleId, path, name);
    setBusy(false);
    if (!result.ok) { setMessage("Não foi possível registrar a assinatura."); return; }
    router.refresh();
  }

  return <form className="decision-form" onSubmit={(event) => { event.preventDefault(); void save(String(new FormData(event.currentTarget).get("signer_name") ?? "")); }}>
    <canvas ref={canvas} width={600} height={200} className="signature-canvas" aria-label="Quadro para o cliente assinar com o dedo"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerLeave={end} onPointerCancel={end} />
    <div className="form-field"><label htmlFor={`signer-${saleId}`}>Nome de quem assinou</label><input id={`signer-${saleId}`} name="signer_name" defaultValue={defaultName} required minLength={3} maxLength={120} /></div>
    {message && <p className="form-error" role="alert">{message}</p>}
    <div className="inline-actions">
      <button className="button-secondary" type="button" onClick={clear}><Eraser size={14} /> Limpar</button>
      <button className="button-primary" type="submit" disabled={busy}>{busy ? <LoaderCircle size={14} className="spin" /> : <PenLine size={14} />} Salvar assinatura</button>
    </div>
  </form>;
}
