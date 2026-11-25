"use client";

import { useEffect, useRef, useState } from "react";

const FRAMES = 3;
const EDGE = 960;
type Step = "idle" | "opening" | "camera" | "sending" | "done" | "closed";

/** Camera capture on the customer's own device. It only sends images: the verdict is computed and kept on the server. */
export function CaptureForm({ token }: { token: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(false);
  const opening = useRef(false);
  const [consent, setConsent] = useState(false);
  const [step, setStep] = useState<Step>("idle");
  const [message, setMessage] = useState("");

  const stop = () => { stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null; };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stop(); };
  }, []);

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
    setStep("sending");
    setMessage("");
    const form = new FormData();
    form.set("consent", consent ? "yes" : "no");
    for (let index = 0; index < FRAMES; index++) {
      const blob = await grab();
      if (!blob) { setStep("camera"); setMessage("A câmera ainda não está pronta. Aguarde um instante e tente de novo."); return; }
      form.append("frame", blob, `frame-${index}.jpg`);
      await new Promise((done) => setTimeout(done, 700));
    }
    if (!mounted.current) return;
    try {
      const response = await fetch(`/api/identidade/${token}`, { method: "POST", body: form });
      if (response.ok) { stop(); setStep("done"); return; }
      const { error } = await response.json().catch(() => ({ error: "unavailable" }));
      const retry = error === "busy" || error === "unavailable" || error === "bad_images";
      setStep(retry ? "camera" : "closed");
      setMessage(error === "busy" ? "O serviço está ocupado. Tente novamente em instantes com o mesmo link."
        : error === "bad_images" ? "As fotos não puderam ser lidas. Tente de novo com boa luz."
        : error === "inconclusive" ? "Não foi possível concluir a conferência. Este link foi encerrado; peça um novo à loja."
        : error === "closed" ? "Este link já foi usado, venceu ou não é válido. Peça outro à loja."
        : error === "no_document" ? "Peça à loja para conferir o documento da proposta e enviar outro link."
        : error === "too_many" ? "Muitas tentativas neste navegador. Aguarde e abra o mesmo link novamente."
        : "O serviço de conferência está indisponível agora. Tente novamente em instantes.");
      if (!retry) stop();
    } catch {
      setStep("camera");
      setMessage("A conexão falhou. Tente novamente.");
    }
  }

  if (step === "done") return <p className="info-banner" role="status">Recebemos suas fotos. Pode fechar esta página; a loja segue com a sua proposta.</p>;
  if (step === "closed") return <p className="form-error" role="alert">{message}</p>;
  const currentStep = step === "idle" || step === "opening" ? 1 : step === "camera" ? 2 : 3;
  const stepLabels = ["Autorizar", "Posicionar rosto", "Enviar fotos"];
  return <div className="boleto-form" aria-busy={step === "opening" || step === "sending"}>
    <ol className="bureau-steps identity-capture-steps" aria-label="Etapas da conferência de identidade">
      {stepLabels.map((label, index) => <li key={label} className={index + 1 < currentStep ? "is-done" : undefined} aria-current={index + 1 === currentStep ? "step" : undefined}><span aria-hidden>{index + 1}</span>{label}</li>)}
    </ol>
    <label className="form-field" style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <input type="checkbox" checked={consent} disabled={step === "opening" || step === "sending"} onChange={(event) => {
        setConsent(event.target.checked);
        if (!event.target.checked) { stop(); setStep("idle"); }
      }} />
      <span>Autorizo a CredMaisPay a comparar meu rosto, capturado agora pela câmera, com a foto do meu documento, apenas para conferir a identidade desta proposta. As imagens da câmera não ficam guardadas; só o resultado da comparação.</span>
    </label>
    {message && <p className="form-error" role="alert">{message}</p>}
    {(step === "camera" || step === "sending") && <video ref={video} playsInline muted aria-label="Prévia da câmera" style={{ width: "100%", maxWidth: 420, borderRadius: 12, background: "#000", transform: "scaleX(-1)" }} />}
    {step === "idle" && <button className="button-primary" type="button" disabled={!consent} onClick={openCamera}>Abrir a câmera</button>}
    {step === "opening" && <p role="status">Aguardando acesso à câmera…</p>}
    {step === "camera" && <div className="inline-actions">
      <button className="button-primary" type="button" disabled={!consent} onClick={send}>Tirar as fotos e enviar</button>
      <button className="button-secondary" type="button" onClick={() => { stop(); setStep("idle"); }}>Fechar a câmera</button>
    </div>}
    {step === "sending" && <p role="status" aria-live="polite">Enviando 3 fotos… mantenha o rosto na tela e não feche esta página.</p>}
  </div>;
}
