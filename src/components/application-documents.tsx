"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from "react";
import { Camera, CheckCircle2, Clock3, FileText, LoaderCircle, UploadCloud } from "lucide-react";
import { PhoneUploadPanel, type PhoneFile } from "@/components/phone-upload-panel";
import { monthBefore } from "@/lib/ui/dates";
import { photoQualityWarning } from "@/lib/ui/image";
import { formatBytes } from "@/lib/ui/masks";
import { allowedTypes, COMPANY_REPRESENTATION, maxFileSize, maxIdentityFileSize, monthLabel, STATEMENT_LAYOUTS, statementSlot, type SendState, type StatementLayout } from "./application-document-rules";

type Props = {
  buyerType: string;
  existingDocuments?: { label: string; detail?: string }[];
  requestedDocuments: string[];
  requestReason?: string;
  storeSegment?: string | null;
  today: string;
  statementLayout: StatementLayout;
  onStatementLayoutChange: (layout: StatementLayout) => void;
  bankMonths: string[];
  checklist: ReactNode;
  phoneFiles: Record<string, PhoneFile>;
  uploadMode: "here" | "phone";
  sendState: Record<string, SendState>;
  onReady: () => void;
  onPhoneFiles: (files: Record<string, PhoneFile>) => void;
  onUploadModeChange: (mode: "here" | "phone") => void;
  onPick: (name: string, has: boolean, warning: string, invalid?: boolean, mime?: string) => void;
};

export function ApplicationDocuments({ buyerType, existingDocuments, requestedDocuments, requestReason, storeSegment, today, statementLayout, onStatementLayoutChange, bankMonths, checklist, phoneFiles, uploadMode, sendState, onReady, onPhoneFiles, onUploadModeChange, onPick }: Props) {
  const company = buyerType === "company";
  const resubmission = Boolean(existingDocuments);
  const focus = resubmission && requestedDocuments.length > 0;
  const requested = (group: string) => requestedDocuments.includes(group);
  const showDoc = (group: string) => !focus || requested(group);
  const statementGroups = STATEMENT_LAYOUTS[statementLayout];
  const pdfSlots = statementGroups.filter((group) => group.length > 1).map(([first]) => statementSlot(first));
  const phoneSlots = focus || statementLayout !== "separate" ? [
    ...(showDoc("identity") ? ["identity"] : []), ...(showDoc("address") ? ["address"] : []),
    ...(showDoc("bank_statement") ? statementGroups.map(([first]) => statementSlot(first)) : []),
    ...(showDoc("income") || showDoc("other") ? [company ? "other_income" : "payslip"] : []),
  ] : undefined;

  useEffect(onReady, [onReady]);

  return <section className="form-panel" data-application-documents>
    <p className="form-microcopy !mt-0 !mb-3">{resubmission ? "Anexe só o que o operador pediu. O que não for trocado continua valendo." : "PDF, JPG ou PNG. Identidade até 15 MiB; demais arquivos até 20 MB."}</p>
    {!resubmission && company && <p className="form-microcopy">Use o RG ou a CNH do representante, os documentos financeiros da empresa e o comprovante dos poderes de representação.</p>}
    {!resubmission && storeSegment === "otica" && <p className="form-microcopy">Envie os documentos da análise de crédito. Receita e imagens clínicas ficam fora desta ficha.</p>}
    {existingDocuments && existingDocuments.length > 0 && <div className="info-banner"><strong>Já enviados:</strong> {existingDocuments.map((document) => document.detail ? `${document.label} (${document.detail})` : document.label).join(" · ")}. Para trocar os extratos, envie os três meses.</div>}
    {resubmission && requestReason && <div className="info-banner" role="status"><strong>Motivo do pedido da análise</strong><p className="whitespace-pre-wrap break-words">{requestReason}</p></div>}
    {resubmission && requestedDocuments.length > 0 && <div className="form-error">A análise pediu: {requestedDocuments.map((group) => ({ identity: "documento de identidade", address: "comprovante de endereço", bank_statement: "extratos de três meses", income: company ? COMPANY_REPRESENTATION.label.toLowerCase() : "comprovante de renda", other: "outro documento (veja o motivo)" } as Record<string, string>)[group] ?? group).join(", ")}. Os campos pedidos estão destacados.</div>}
    {showDoc("bank_statement") && <div className="form-field">
      <label htmlFor="statement-layout">Como estão os extratos dos três meses?</label>
      <select id="statement-layout" value={statementLayout} onChange={(event) => onStatementLayoutChange(event.currentTarget.value as StatementLayout)}>
        <option value="separate">Três arquivos, um por mês</option>
        <option value="combined">Um PDF com os três meses</option>
        <option value="recent">Dois arquivos, com os meses mais recentes no mesmo PDF</option>
        <option value="older">Dois arquivos, com os meses mais antigos no mesmo PDF</option>
      </select>
    </div>}
    <PhoneUploadPanel key={buyerType} onFiles={onPhoneFiles} onModeChange={onUploadModeChange} slots={phoneSlots} pdfSlots={pdfSlots} company={company} />
    {checklist}
    <details open={uploadMode === "here"} className="documents-here"><summary className="disclosure-button">{uploadMode === "phone" ? "Prefere anexar algum arquivo por aqui? Abrir os campos" : "Anexar arquivos"}</summary><div className="documents-form-grid" key={buyerType}>
      {showDoc("identity") && <FileField name="identity" label="RG ou CNH" required={uploadMode === "here" && (!resubmission || requested("identity")) && !phoneFiles.identity} phone={Boolean(phoneFiles.identity)} highlight={requested("identity")} onPick={onPick} sending={sendState} />}
      {showDoc("address") && <FileField name="address" label={company ? "Comprovante de endereço da empresa" : "Comprovante de endereço"} required={uploadMode === "here" && (!resubmission || requested("address")) && !phoneFiles.address} phone={Boolean(phoneFiles.address)} highlight={requested("address")} onPick={onPick} sending={sendState} />}
      {showDoc("bank_statement") && <div className="form-microcopy" style={{ gridColumn: "1 / -1" }}>
        <p>Extratos dos últimos três meses ({[1, 2, 3].map((number) => monthLabel(monthBefore(today, number))).join(", ")}).</p>
        <details><summary className="cursor-pointer font-semibold disclosure-button">Mudar os meses</summary><div className="inline-actions mt-2">
          {[1, 2, 3].map((number) => <label key={number}>Extrato {number} <input className="month-input" aria-label={`Mês do extrato bancário ${number}`} type="month" name={`bank_month_${number}`} defaultValue={monthBefore(today, number)} max={monthBefore(today, 0)} required /></label>)}
        </div></details>
      </div>}
      {showDoc("bank_statement") && [1, 2, 3].map((number) => {
        const slot = statementSlot(number);
        const group = statementGroups.find(([first]) => number === first);
        const months = group?.map((month) => monthLabel(bankMonths[month - 1] || monthBefore(today, month))).join(", ");
        return <FileField key={slot} name={slot} label={`${company ? "Extrato da empresa" : "Extrato bancário"} · ${months ?? ""}`} hidden={!group} pdfOnly={Boolean(group && group.length > 1)} required={Boolean(group && uploadMode === "here" && (!resubmission || requested("bank_statement")) && !phoneFiles[slot])} phone={Boolean(phoneFiles[slot])} highlight={requested("bank_statement")} onPick={onPick} sending={sendState} />;
      })}
      {!company && (showDoc("income") || showDoc("other")) && <FileField name="payslip" label="Holerite" hint="Holerite ou outro comprovante: envie pelo menos um." phone={Boolean(phoneFiles.payslip)} highlight={requested("income")} onPick={onPick} sending={sendState} />}
      {(showDoc("income") || showDoc("other")) && <FileField name="other_income" label={company ? COMPANY_REPRESENTATION.label : "Outro comprovante de renda"} hint={company ? "Ex.: contrato social ou procuração com os poderes do representante." : "Ex.: extrato de benefício ou declaração."} phone={Boolean(phoneFiles.other_income)} highlight={requested("income") || requested("other")} onPick={onPick} sending={sendState} />}
    </div></details>
  </section>;
}

const SEND_LABELS: Record<SendState, string> = { fila: "Na fila para envio", enviando: "Enviando…", enviado: "Enviado" };

function FileField({ name, label, required = false, hint, phone = false, highlight = false, hidden = false, pdfOnly = false, onPick, sending = {} }: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  /** A photo for this slot already arrived from the phone. */
  phone?: boolean;
  /** Requested by the analyst in the last decision. */
  highlight?: boolean;
  hidden?: boolean;
  pdfOnly?: boolean;
  /** Tells the checklist whether this slot has a valid file and any photo warning. */
  onPick?: (name: string, has: boolean, warning: string, invalid?: boolean, mime?: string) => void;
  /** Send state of every slot during submission, by field name. */
  sending?: Record<string, SendState>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState("");
  const [quality, setQuality] = useState("");
  const maxSize = name === "identity" ? maxIdentityFileSize : maxFileSize;
  const sizeLabel = name === "identity" ? "15 MiB" : "20 MB";

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const field = event.currentTarget;
    const selected = field.files?.[0];
    if (!selected) { setFile(null); setError(""); field.setCustomValidity(""); onPick?.(name, false, ""); return; }
    const problem = pdfOnly && selected.type !== "application/pdf" ? "Use um PDF para anexar mais de um mês." : !allowedTypes.includes(selected.type) ? "Use PDF, JPG ou PNG." : selected.size > maxSize ? `O arquivo passa de ${sizeLabel}.` : "";
    field.setCustomValidity(problem);
    setError(problem);
    setFile(problem ? null : { name: selected.name, size: selected.size });
    setQuality("");
    onPick?.(name, !problem, "", Boolean(problem), selected.type);
    if (!problem && selected.type.startsWith("image/")) void photoQualityWarning(selected).then((warning) => {
      if (input.current?.files?.[0] !== selected) return;
      setQuality(warning); onPick?.(name, true, warning, false, selected.type);
    });
  }

  // Dropped file or camera photo: put it in the named input and let its change handler validate it, as a picked file.
  function takeFile(files: FileList | null | undefined) {
    const picked = files?.[0];
    if (!picked || !input.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(picked);
    input.current.files = transfer.files;
    input.current.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const onDrop = (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(false); takeFile(event.dataTransfer.files); };
  const state = file ? sending[name] : undefined;

  return <div hidden={hidden} className={`document-upload ${file || phone ? "has-file" : ""} ${error ? "has-error" : ""} ${highlight ? "is-requested" : ""} ${dragging ? "is-dragging" : ""}`}
    onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
    <label className="upload-label" htmlFor={name}>{label}<span>{highlight ? "Pedido pela análise. " : ""}{phone && !file ? "Recebido pelo celular (pode trocar aqui)." : required ? "Obrigatório." : hint ?? "Opcional."}</span></label>
    <div className="upload-drop">
      <UploadCloud size={18} aria-hidden />
      <span className="upload-drop-text">Arraste o arquivo aqui ou escolha</span>
      <input ref={input} id={name} name={name} type="file" accept={pdfOnly ? "application/pdf" : "application/pdf,image/jpeg,image/png"} required={required} disabled={hidden} onChange={onChange} aria-describedby={`${name}-status`} />
      {/* Phones: opens the rear camera straight away; the photo goes into the field above. */}
      {!pdfOnly && <label className="button-secondary upload-camera"><Camera size={16} aria-hidden /> Tirar foto<input type="file" accept="image/jpeg,image/png" capture="environment" className="sr-only" disabled={hidden} onChange={(event) => { takeFile(event.currentTarget.files); event.currentTarget.value = ""; }} /></label>}
    </div>
    <span id={`${name}-status`} className="upload-status" aria-live="polite">
      {quality && <small className="field-warning">{quality}</small>}
      {error ? error : file ? <>{state === "enviando" ? <LoaderCircle size={13} className="spin" aria-hidden /> : state === "fila" ? <Clock3 size={13} aria-hidden /> : <CheckCircle2 size={13} aria-hidden />} <FileText size={13} aria-hidden /> {file.name} · {formatBytes(file.size)}{state ? ` · ${SEND_LABELS[state]}` : ""}</> : null}
    </span>
  </div>;
}
