"use client";

import { useEffect, useRef, useState } from "react";
import { ScanBarcode, X } from "lucide-react";

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type DetectorClass = new () => Detector;

/**
 * "Ler código": reads a barcode with the rear camera (browser BarcodeDetector, no library) and fills the field
 * with id `target`. A text input gets the code; a select picks the option whose `data-codes` (JSON list) has it.
 * Browsers without the API (iPhone Safari) get a message to type the code. The camera stops when the dialog closes.
 */
export function BarcodeScanButton({ target, submit = false, className = "ob-btn" }: { target: string; submit?: boolean; className?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef(0);
  const [message, setMessage] = useState("");
  const [live, setLive] = useState(false);

  const stop = () => {
    window.clearTimeout(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setLive(false);
  };
  // Leaving the page with the dialog open still turns the camera off.
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop());
  }, []);
  const close = () => { stop(); if (dialog.current?.open) dialog.current.close(); };

  const found = (raw: string) => {
    const code = raw.trim().slice(0, 80);
    const field = document.getElementById(target);
    if (field instanceof HTMLSelectElement) {
      const option = [...field.options].find((item) => {
        try { return (JSON.parse(item.dataset.codes ?? "[]") as string[]).includes(code); } catch { return false; }
      });
      if (!option) { stop(); setMessage(`Nenhum produto com o código ${code}. Confira o código de barras ou o SKU no cadastro do produto.`); return; }
      field.value = option.value;
      field.dispatchEvent(new Event("change", { bubbles: true }));
    } else if (field instanceof HTMLInputElement) {
      // The native setter keeps React-controlled inputs in sync.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, field.maxLength > 0 ? code.slice(0, field.maxLength) : code);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }
    close();
    if (field instanceof HTMLElement) field.focus();
    if (submit && (field instanceof HTMLInputElement || field instanceof HTMLSelectElement)) field.form?.requestSubmit();
  };

  const open = async () => {
    setMessage("");
    dialog.current?.showModal();
    const Barcode = (window as Window & { BarcodeDetector?: DetectorClass }).BarcodeDetector;
    if (!Barcode || !navigator.mediaDevices?.getUserMedia) {
      setMessage("Este navegador não lê código de barras pela câmera (por exemplo, no iPhone). Digite o código no campo ou use um leitor de código USB.");
      return;
    }
    setMessage("Aponte a câmera traseira para o código de barras.");
    try {
      const detector = new Barcode();
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
      if (!dialog.current?.open || !video.current) { media.getTracks().forEach((track) => track.stop()); return; }
      stream.current = media;
      video.current.srcObject = media;
      await video.current.play();
      setLive(true);
      const scan = async () => {
        if (!stream.current || !video.current) return;
        try {
          const [hit] = await detector.detect(video.current);
          if (hit?.rawValue && stream.current) { found(hit.rawValue); return; }
        } catch { /* frame not ready yet */ }
        if (stream.current) timer.current = window.setTimeout(scan, 250);
      };
      void scan();
    } catch {
      stop();
      setMessage("Não foi possível abrir a câmera. Permita o acesso à câmera no navegador ou digite o código no campo.");
    }
  };

  return <>
    <button type="button" className={className} onClick={open}><ScanBarcode size={16} aria-hidden /> Ler código</button>
    <dialog ref={dialog} className="st-scan" aria-labelledby={`${target}-scan-title`} onClose={stop}>
      <div className="st-scan-head"><h2 id={`${target}-scan-title`}>Ler código de barras</h2><button type="button" className="ob-btn" aria-label="Fechar leitor" onClick={close}><X size={18} aria-hidden /></button></div>
      <video ref={video} className="st-scan-video" hidden={!live} muted playsInline aria-label="Imagem da câmera" />
      <p role="status">{message}</p>
      <button type="button" className="ob-btn" onClick={close}>Fechar</button>
    </dialog>
  </>;
}
