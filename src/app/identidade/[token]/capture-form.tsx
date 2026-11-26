"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import "./capture.css";

const FRAMES = 3;
const EDGE = 960;
type Step = "idle" | "opening" | "camera" | "capturing" | "sending" | "done" | "closed";
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Camera capture on the customer's own device. It only sends images: the verdict is computed and kept on the server. */
export function CaptureForm({ token }: { token: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(false);
  const opening = useRef(false);
  const capturing = useRef(false);
  const speaking = useRef(false);
  const [consent, setConsent] = useState(false);
  const [audio, setAudio] = useState(true);
  const [step, setStep] = useState<Step>("idle");
  const [frame, setFrame] = useState(0);
  const [continueTo, setContinueTo] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const stop = () => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
      if (speaking.current) window.speechSynthesis?.cancel();
    };
  }, []);

  function announce(text: string) {
    if (!audio || !window.speechSynthesis || typeof SpeechSynthesisUtterance !== "function") return;
    try {
      const prompt = new SpeechSynthesisUtterance(text);
      prompt.lang = "pt-BR";
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(prompt);
      speaking.current = true;
    } catch { /* The visible instructions and live text remain available. */ }
  }

  async function openCamera() {
    if (opening.current || stream.current) return;
    opening.current = true;
    setStep("opening");
    setMessage("");
    try {
      const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false });
      if (!mounted.current) { camera.getTracks().forEach((track) => track.stop()); return; }
      stream.current = camera;
      setStep("camera");
      requestAnimationFrame(() => {
        if (!video.current || !stream.current) return;
        video.current.srcObject = stream.current;
        void video.current.play().catch(() => {
          if (!mounted.current || stream.current !== camera) return;
          stop();
          setStep("idle");
          setMessage("A câmera abriu, mas a prévia não iniciou. Tente abrir novamente.");
        });
      });
    } catch {
      if (mounted.current) {
        setStep("idle");
        setMessage(navigator.mediaDevices
          ? "Não foi possível abrir a câmera. Confira as permissões do navegador e tente de novo."
          : "A câmera não está disponível neste navegador. Abra o link em um aparelho com câmera ou peça ajuda à loja.");
      }
    } finally {
      opening.current = false;
    }
  }

  const grab = () => new Promise<Blob | null>((resolve) => {
    const source = video.current;
    if (!source || !source.videoWidth) return resolve(null);
    const scale = Math.min(1, EDGE / Math.max(source.videoWidth, source.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(resolve, "image/jpeg", 0.88);
  });

  async function send() {
    if (capturing.current || !consent || !stream.current) return;
    capturing.current = true;
    setStep("capturing");
    setFrame(0);
    setMessage("");
    announce("Vamos tirar três fotos. Olhe para a câmera.");
    try {
      const form = new FormData();
      form.set("consent", "yes");
      form.set("capture_source", "camera");
      await wait(1800);
      for (let index = 0; index < FRAMES; index++) {
        if (!mounted.current) return;
        setFrame(index + 1);
        announce(`Foto ${index + 1} de ${FRAMES}.`);
        await wait(1100);
        if (!mounted.current) return;
        const blob = await grab();
        if (!blob) { setStep("camera"); setMessage("A câmera ainda não está pronta. Aguarde um instante e tente de novo."); return; }
        form.append("frame", blob, `frame-${index}.jpg`);
      }
      if (!mounted.current) return;
      stop();
      setStep("sending");
      announce("Enviando as fotos.");
      const response = await fetch(`/api/identidade/${token}`, { method: "POST", body: form });
      const payload = await response.json().catch(() => null);
      if (!mounted.current) return;
      if (response.ok && payload?.ok === true) {
        if (typeof payload.continueTo === "string" && /^\/cliente\/compras\/[0-9a-f-]{36}#contrato$/i.test(payload.continueTo)) setContinueTo(payload.continueTo);
        setStep("done");
        announce("Fotos recebidas.");
        return;
      }
      const error = payload?.error ?? "unavailable";
      const retry = error === "busy" || error === "unavailable" || error === "bad_images";
      setStep(retry ? "idle" : "closed");
      setMessage(error === "busy" ? "O serviço está ocupado. Tente novamente em instantes com o mesmo link."
        : error === "bad_images" ? "As fotos não puderam ser lidas. Tente de novo com boa luz."
        : error === "inconclusive" ? "Não foi possível concluir a conferência. Este link foi encerrado; peça um novo à loja."
        : error === "closed" ? "Este link já foi usado, venceu ou não é válido. Peça outro à loja."
        : error === "no_document" ? "Peça à loja para conferir o documento da proposta e enviar outro link."
        : error === "too_many" ? "Muitas tentativas neste navegador. Aguarde e abra o mesmo link novamente."
        : "O serviço de conferência está indisponível agora. Tente novamente em instantes.");
    } catch {
      if (mounted.current) { stop(); setStep("idle"); setMessage("Não foi possível enviar as fotos. Abra a câmera e tente novamente."); }
    } finally {
      capturing.current = false;
    }
  }

  if (step === "done") return <div className="boleto-form">
    <p className="info-banner" role="status">Recebemos suas fotos para conferência.</p>
    {continueTo ? <><p>Agora você pode abrir o contrato da compra. A assinatura ainda depende das confirmações exigidas para ela.</p><div><Link className="button-primary" href={continueTo}>Ver contrato da compra</Link></div></> : <p>A loja segue com a proposta e envia o link do contrato quando ele estiver disponível.</p>}
  </div>;
  if (step === "closed") return <p className="form-error" role="alert">{message}</p>;
  const currentStep = step === "idle" || step === "opening" ? 1 : step === "camera" ? 2 : 3;
  const busy = step === "opening" || step === "capturing" || step === "sending";
  const stepLabels = ["Autorizar", "Posicionar rosto", "Tirar e enviar fotos"];
  return <div className="boleto-form">
    <ol className="bureau-steps identity-capture-steps" aria-label="Etapas da conferência de identidade">
      {stepLabels.map((label, index) => <li key={label} className={index + 1 < currentStep ? "is-done" : undefined} aria-current={index + 1 === currentStep ? "step" : undefined}><span aria-hidden>{index + 1}</span>{label}</li>)}
    </ol>
    <label className="form-field" style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => {
        setConsent(event.target.checked);
        if (!event.target.checked) { stop(); setStep("idle"); }
      }} />
      <span>Autorizo a CredMaisPay a comparar meu rosto, capturado agora pela câmera, com a foto do meu documento, apenas para conferir a identidade desta proposta. As imagens da câmera não ficam guardadas; só o resultado da comparação.</span>
    </label>
    {message && <p className="form-error" role="alert">{message}</p>}
    {(step === "camera" || step === "capturing") && <div className="identity-camera"><video ref={video} playsInline muted aria-label="Prévia da câmera" /><span className="identity-face-guide" aria-hidden="true" /></div>}
    {step === "idle" && <button className="button-primary" type="button" disabled={!consent} onClick={openCamera}>Abrir a câmera</button>}
    {step === "camera" && <>
      <p id="identity-camera-instructions">Alinhe o rosto na moldura oval e olhe para a câmera. Vamos tirar três fotos, uma de cada vez.</p>
      <label className="cancel-confirm"><input type="checkbox" checked={audio} onChange={(event) => setAudio(event.target.checked)} /> Ouvir as instruções da câmera</label>
      <div className="inline-actions">
        <button className="button-primary" type="button" onClick={send} aria-describedby="identity-camera-instructions">Tirar e enviar 3 fotos</button>
        <button className="button-secondary" type="button" onClick={() => { stop(); setStep("idle"); }}>Fechar a câmera</button>
      </div>
    </>}
    <div role="status" aria-live="polite" aria-atomic="true">
      {step === "opening" ? "Aguardando acesso à câmera…" : step === "capturing"
        ? frame ? `Foto ${frame} de ${FRAMES}… mantenha o rosto na moldura.` : "Preparando as três fotos… olhe para a câmera."
        : step === "sending" ? "Enviando as três fotos… aguarde a confirmação." : null}
    </div>
  </div>;
}
