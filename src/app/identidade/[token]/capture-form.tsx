"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Camera } from "lucide-react";
import { compressImage } from "@/lib/ui/image";
import "./capture.css";

const FRAMES = 3;
const EDGE = 960;
type Step = "idle" | "opening" | "camera" | "capturing" | "sending" | "done" | "closed";
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Camera capture on the customer's own device. It only sends images: the verdict is computed and kept on the server. */
export function CaptureForm({ token, contract, sessionContract, onSessionStatus }: { token: string; contract?: { sha256: string; documentOcr?: boolean }; sessionContract?: { saleId: string }; onSessionStatus?: (status: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const mounted = useRef(false);
  const opening = useRef(false);
  const capturing = useRef(false);
  const speaking = useRef(false);
  const [consent, setConsent] = useState(false);
  const [documentOcrConsent, setDocumentOcrConsent] = useState(false);
  const [audio, setAudio] = useState(true);
  const [step, setStep] = useState<Step>("idle");
  const [frame, setFrame] = useState(0);
  const [continueTo, setContinueTo] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [documentType, setDocumentType] = useState("rg");
  const [documentFront, setDocumentFront] = useState<File | null>(null);
  const [documentBack, setDocumentBack] = useState<File | null>(null);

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
    if (capturing.current || !consent || !stream.current || (contract && !documentFront)) return;
    capturing.current = true;
    setStep("capturing");
    setFrame(0);
    setMessage("");
    announce("Vamos tirar três fotos. Olhe para a câmera.");
    try {
      const form = new FormData();
      form.set("consent", "yes");
      form.set("capture_source", "camera");
      if (sessionContract) form.set("sale_id", sessionContract.saleId);
      if (contract && documentFront) {
        form.set("body_sha256", contract.sha256);
        if (contract.documentOcr && documentOcrConsent) form.set("document_ocr_consent", "yes");
        form.set("document_type", documentType);
        form.set("document", await compressImage(documentFront, 2000, 0.85, 2_500_000));
        if (documentBack) form.set("document_back", await compressImage(documentBack, 2000, 0.85, 2_500_000));
      }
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
      const endpoint = sessionContract ? "/api/cliente/aceite/identidade" : contract ? `/api/identidade/contrato/${token}` : `/api/identidade/${token}`;
      const response = await fetch(endpoint, { method: "POST", body: form });
      const payload = await response.json().catch(() => null);
      if (!mounted.current) return;
      if (response.ok && payload?.ok === true) {
        if (contract) {
          window.history.replaceState(null, "", "#contrato");
          window.location.reload();
          return;
        }
        if (sessionContract) {
          const status = payload.state === "ready" ? "ready" : "pending_review";
          onSessionStatus?.(status);
          setMessage(status === "ready" ? "Rosto confirmado. Agora aceite o contrato." : "Facial recebida; a conferência está em análise.");
          setStep("done");
          announce("Fotos recebidas para conferência.");
          return;
        }
        if (typeof payload.continueTo === "string" && /^\/cliente\/compras\/[0-9a-f-]{36}#contrato$/i.test(payload.continueTo)) setContinueTo(payload.continueTo);
        setStep("done");
        announce("Fotos recebidas.");
        return;
      }
      const error = payload?.error ?? "unavailable";
      // Another tab or a submitted request with a lost response can advance the server state.
      if (sessionContract && ["pending_review", "ready", "invalid_session", "closed", "no_document", "duplicate"].includes(error)) {
        onSessionStatus?.(error);
        return;
      }
      const retry = error === "busy" || error === "unavailable" || error === "bad_images";
      setStep(retry ? "idle" : "closed");
      setMessage(error === "busy" ? "O serviço está ocupado. Tente novamente em instantes com o mesmo link."
        : error === "bad_images" ? contract ? "Envie fotos legíveis em JPG ou PNG, de até 2,5 MB, e tire novas selfies." : "As fotos não puderam ser lidas. Tente de novo com boa luz."
        : error === "text_changed" ? "O contrato mudou durante o envio. Recarregue a página para continuar."
        : error === "inconclusive" ? "Não foi possível concluir a conferência. Este link foi encerrado; peça um novo à loja."
        : error === "closed" ? "Este link já foi usado, venceu ou não é válido. Peça outro à loja."
        : error === "no_document" ? "Peça à loja para conferir o documento da proposta e enviar outro link."
        : error === "too_many" ? "Muitas tentativas neste navegador. Aguarde e abra o mesmo link novamente."
        : "O serviço de conferência está indisponível agora. Tente novamente em instantes.");
    } catch {
      if (mounted.current) {
        stop();
        if (sessionContract) { onSessionStatus?.("checking"); return; }
        setStep("idle");
        setMessage("Não foi possível confirmar o envio. Atualize a página antes de tentar novamente.");
      }
    } finally {
      capturing.current = false;
    }
  }

  if (step === "done") return <div className="boleto-form">
    {sessionContract && <p className="info-banner" role="status">{message || "A conferência facial foi recebida. Quando aprovada, você poderá aceitar o contrato aqui."}</p>}
    {!sessionContract && <p className="info-banner" role="status">Recebemos suas fotos para conferência.</p>}
    {sessionContract ? null : continueTo ? <><p>Agora você pode abrir o contrato da compra. A assinatura ainda depende das confirmações exigidas para ela.</p><div><Link className="button-primary" href={continueTo}>Ver contrato da compra</Link></div></> : <p>A loja segue com a proposta e envia o link do contrato quando ele estiver disponível.</p>}
  </div>;
  if (step === "closed") return <><p className="form-error" role="alert">{message}</p>
    {contract && <a className="button-secondary" href="#atendimento">Falar com a loja</a>}
  </>;
  const currentStep = step === "idle" || step === "opening" ? 1 : step === "camera" ? 2 : 3;
  const busy = step === "opening" || step === "capturing" || step === "sending";
  const stepLabels = [contract ? "Documento e autorização" : "Autorizar", "Posicionar rosto", "Tirar e enviar fotos"];
  const missing = [...(contract && !documentFront ? ["a foto da frente do documento"] : []), ...(!consent ? ["a autorização"] : [])];
  const photo = (label: string, file: File | null, pick: (file: File | null) => void) => <div className="identity-photo">
    <span>{label}<small role="status">{file ? "Foto escolhida" : "Nenhuma foto"}</small></span>
    <label className="button-secondary file-pick"><Camera size={16} aria-hidden /> {file ? "Trocar foto" : "Tirar ou escolher foto"}
      <input type="file" accept="image/jpeg,image/png" aria-label={label} onChange={(event) => pick(event.target.files?.[0] ?? null)} /></label>
  </div>;
  return <div className="boleto-form identity-capture">
    <ol className="identity-capture-steps" aria-label="Etapas da conferência de identidade">
      {stepLabels.map((label, index) => <li key={label} className={index + 1 < currentStep ? "is-done" : undefined} aria-current={index + 1 === currentStep ? "step" : undefined}><span aria-hidden>{index + 1}</span>{label}</li>)}
    </ol>
    {contract && <fieldset className="identity-document" disabled={busy}>
      <legend>Foto do seu documento</legend>
      <p className="status-explainer">Use o documento original, com boa luz. A foto, o nome e o CPF precisam estar legíveis.</p>
      <label className="form-field"><span>Tipo de documento</span><select value={documentType} onChange={(event) => setDocumentType(event.target.value)}><option value="rg">RG</option><option value="cnh">CNH</option></select></label>
      {photo("Frente do documento", documentFront, setDocumentFront)}
      {photo("Verso do documento, se houver", documentBack, setDocumentBack)}
    </fieldset>}
    <label className="identity-consent">
      <input type="checkbox" checked={consent} disabled={busy} onChange={(event) => {
        setConsent(event.target.checked);
        if (!event.target.checked) { stop(); setStep("idle"); }
      }} />
      <span>{sessionContract
        ? "Autorizo a CredCompras a capturar três imagens do meu rosto e compará-las com o documento de identidade já enviado na ficha para confirmar minha identidade neste contrato. As imagens ficam em armazenamento privado, vinculadas ao contrato e com acesso auditado, e não são apagadas automaticamente após a decisão. Se a conferência automática não for conclusiva, um analista autorizado poderá revisar as imagens em até 72 horas."
        : contract
        ? "Autorizo a CredCompras a conferir minha identidade para esta assinatura, comparando automaticamente meu rosto com a foto do documento. Se a conferência automática não confirmar, um analista autorizado revisa as imagens por até 72 horas. As imagens ficam no armazenamento privado, vinculadas ao contrato e protegidas por acesso auditado; não são apagadas automaticamente após a decisão."
        : "Autorizo a CredCompras a comparar meu rosto, capturado agora pela câmera, com a foto do meu documento, apenas para conferir a identidade desta proposta. As imagens ficam no armazenamento privado, vinculadas à proposta e protegidas por acesso auditado; não são apagadas automaticamente."}</span>
    </label>
    {contract?.documentOcr && <p className="form-microcopy !m-0">A próxima autorização é opcional e pode aprovar a conferência na hora.</p>}
    {contract?.documentOcr && <label className="identity-consent">
      <input type="checkbox" checked={documentOcrConsent} disabled={busy} onChange={(event) => setDocumentOcrConsent(event.target.checked)} />
      <span>Autorizo a leitura do CPF do documento pela OpenAI, para confirmar que o documento é meu. Só as imagens do documento são enviadas; as selfies ficam na CredCompras. Com esta opção a conferência pode ser aprovada na hora. Sem ela, um analista confere.</span>
    </label>}
    {message && <p className="form-error" role="alert">{message}</p>}
    {(step === "camera" || step === "capturing") && <div className="identity-camera"><video ref={video} playsInline muted aria-label="Prévia da câmera" /><span className="identity-face-guide" aria-hidden="true" /></div>}
    {step === "idle" && <button className="button-primary" type="button" disabled={!consent || (Boolean(contract) && !documentFront)} onClick={openCamera}>Abrir a câmera</button>}
    {step === "idle" && missing.length > 0 && <p className="form-microcopy !m-0" role="status">Para continuar, falta {missing.join(" e ")}.</p>}
    {(contract || sessionContract) && (step === "idle" || step === "opening") && <details className="acc-more">
      <summary>Não consigo usar a câmera</summary>
      <p>Permita o acesso à câmera no navegador ou use outro aparelho de confiança. Se precisar de ajuda, peça orientação à loja. A confirmação continua sendo feita por você. Não compartilhe o link nem o código de acesso.</p>
      {contract && <a className="button-secondary" href="#atendimento">Ver contatos da loja</a>}
    </details>}
    {step === "camera" && <>
      <p id="identity-camera-instructions">Alinhe o rosto na moldura oval e olhe para a câmera. Vamos tirar três fotos, uma de cada vez.</p>
      <label className="cancel-confirm"><input type="checkbox" checked={audio} onChange={(event) => setAudio(event.target.checked)} /> Ouvir as instruções da câmera</label>
      <div className="inline-actions">
        <button className="button-primary" type="button" disabled={Boolean(contract) && !documentFront} onClick={send} aria-describedby="identity-camera-instructions">Tirar e enviar 3 fotos</button>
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
