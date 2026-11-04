"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, FileText, LoaderCircle, ShieldCheck } from "lucide-react";
import { createDraftApplication, submitDraftApplication } from "@/app/actions/applications";
import { calculateInstallmentTerms, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { addDays, monthBefore } from "@/lib/ui/dates";
import { formatBytes, maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";
import { validCpf } from "@/lib/validation/cpf";
import { fillAddressFromCep, validPhone } from "@/lib/ui/cep";
import { compressImage, photoQualityWarning } from "@/lib/ui/image";
import { PhoneUploadPanel, type PhoneFile } from "@/components/phone-upload-panel";

type InitialValues = Partial<Record<
  "full_name" | "cpf" | "birth_date" | "phone" | "email" | "postal_code" | "address_line" |
  "address_number" | "address_complement" | "neighborhood" | "city" | "state" | "occupation" |
  "monthly_income" | "proposed_sale_amount" | "proposed_entry" | "proposed_installment_count" |
  "proposed_payment_frequency" | "proposed_first_due_on" | "sale_description" | "customer_waiting" | "product_id" | "variant_id", string
>>;

/** `today` is the current date in Brazil, computed on the server so SSR and hydration agree. */
type Props = {
  /** Installment limit of the store segment (the database enforces it too). */
  maxInstallments?: number;
  initialRequestKey?: string;
  initialValues?: InitialValues;
  defaultPaymentRatesBps: Record<PaymentFrequency, number>;
  today: string;
  /** CredMaisPay commission on the product, shown so the store sees what it receives. */
  commissionRateBps?: number;
  /** Documents the analyst asked for (identity, address, bank_statement, income, other). */
  requestedDocuments?: string[];
  /** Resubmission after a request for information: documents already sent stay unless replaced. */
  existingDocuments?: { label: string; detail?: string }[];
  /** Products and plans saved by the store (fill the proposal in one click). */
  products?: { id: string; name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: PaymentFrequency; variants?: { id: string; label: string; price_cents: number | null }[] }[];
  /** Photos already sent by the customer (self-service form), by slot. */
  initialPhoneFiles?: Record<string, PhoneFile>;
};
type ManifestDocument = {
  document_type: "identity" | "address" | "bank_statement" | "payslip" | "other_income";
  file_name: string;
  mime_type: "application/pdf" | "image/jpeg" | "image/png";
  file_size_bytes: number;
  object_path: string;
  statement_month: string | null;
};

const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
const maxFileSize = 20 * 1024 * 1024;
const bucket = "application-documents";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const FILE_LABELS: Record<string, string> = {
  identity: "RG ou CNH",
  address: "comprovante de endereço",
  bank_statement_1: "extrato bancário 1",
  bank_statement_2: "extrato bancário 2",
  bank_statement_3: "extrato bancário 3",
  payslip: "holerite",
  other_income: "outro comprovante de renda",
};

function fileExtension(mime: string) {
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/jpeg") return "jpg";
  return "png";
}

const masked = (mask: (value: string) => string) => (event: ChangeEvent<HTMLInputElement>) => {
  event.currentTarget.value = mask(event.currentTarget.value);
};

export function ApplicationForm({ maxInstallments = 12, initialRequestKey, initialValues = {}, defaultPaymentRatesBps, today, commissionRateBps = 0, existingDocuments, requestedDocuments = [], products = [], initialPhoneFiles }: Props) {
  const resubmission = Boolean(existingDocuments);
  const router = useRouter();
  const requestKey = useRef(initialRequestKey ?? "");
  const errorRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  // Photos received from the phone (QR code), by file slot.
  const [phoneFiles, setPhoneFiles] = useState<Record<string, PhoneFile>>(initialPhoneFiles ?? {});
  // Photos already received with a self-service form stay; new phone photos are added on top.
  const onPhoneFiles = useCallback((files: Record<string, PhoneFile>) => setPhoneFiles({ ...(initialPhoneFiles ?? {}), ...files }), [initialPhoneFiles]);
  const [uploadMode, setUploadMode] = useState<"here" | "phone">("here");
  // Files chosen on this device, by slot, with the photo warning (feeds the document checklist).
  const [picked, setPicked] = useState<Record<string, { has: boolean; warning: string }>>({});
  const onPick = useCallback((name: string, has: boolean, warning: string) => setPicked((current) => ({ ...current, [name]: { has, warning } })), []);
  const requested = (group: string) => requestedDocuments.includes(group);
  // Resubmission with specific documents requested: show only those (data sections stay collapsed).
  const focus = resubmission && requestedDocuments.length > 0;
  const showDoc = (group: string) => !focus || requested(group);
  const phoneSlots = focus ? [
    ...(requested("identity") ? ["identity"] : []), ...(requested("address") ? ["address"] : []),
    ...(requested("bank_statement") ? ["bank_statement_1", "bank_statement_2", "bank_statement_3"] : []),
    ...(requested("income") || requested("other") ? ["payslip"] : []),
  ] : undefined;
  const formRef = useRef<HTMLFormElement>(null);
  const [emailHint, setEmailHint] = useState("");
  // Warn before leaving the page with data typed and not sent.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      const form = formRef.current;
      if (!form || busy) return;
      const typed = Array.from(form.elements).some((element) => element instanceof HTMLInputElement && element.type !== "hidden" && element.type !== "file" && element.value && element.defaultValue !== element.value);
      if (typed) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [busy]);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [saleAmount, setSaleAmount] = useState(initialValues.proposed_sale_amount ?? "");
  const [entryAmount, setEntryAmount] = useState(initialValues.proposed_entry ?? "0");
  const [installmentCount, setInstallmentCount] = useState(initialValues.proposed_installment_count ?? "6");
  // Product sold (stock goes down when the sale is completed); only products of the store are listed.
  const [productId, setProductId] = useState(products.some((item) => item.id === initialValues.product_id) ? initialValues.product_id! : "");
  const [variantId, setVariantId] = useState(initialValues.variant_id ?? "");
  const productVariants = products.find((item) => item.id === productId)?.variants ?? [];
  const [paymentFrequency, setPaymentFrequency] = useState<PaymentFrequency>(
    PAYMENT_FREQUENCIES.find((frequency) => frequency === initialValues.proposed_payment_frequency) ?? "monthly",
  );
  const saleAmountCents = Math.round(Number(saleAmount) * 100);
  const entryAmountCents = Math.round(Number(entryAmount || "0") * 100);
  const count = Number(installmentCount);
  const rateBps = defaultPaymentRatesBps[paymentFrequency];
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try {
    quote = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count, rateBps });
  } catch { /* Inputs are incomplete while the store fills the form. */ }
  const entryTooHigh = saleAmountCents > 0 && entryAmountCents >= saleAmountCents;
  // Informative only: entry that keeps the installment (as a monthly amount) within 30% of the declared income.
  const [income, setIncome] = useState(initialValues.monthly_income ?? "");
  const incomeCents = Math.round(Number(income || "0") * 100);
  const perMonth = { monthly: 1, fortnightly: 26 / 12, weekly: 52 / 12 }[paymentFrequency];
  const maxInstallmentCents = Math.floor(incomeCents * 0.3 / perMonth);
  // installment = ceil((sale - entry + surcharge × n) / n) <= max  <=>  entry >= sale + surcharge × n - max × n
  const entryForIncome = quote && incomeCents > 0 ? Math.max(0, saleAmountCents + quote.surchargePerInstallmentCents * count - maxInstallmentCents * count) : null;

  useEffect(() => {
    // Older versions kept the draft key in sessionStorage, which could reuse another customer's draft.
    try { sessionStorage.removeItem("credmaispay-draft-key"); } catch { /* storage unavailable */ }
  }, []);

  const DRAFT_KEY = "credmaispay-ficha-rascunho";
  const autosave = !initialRequestKey;
  useEffect(() => {
    if (!autosave) return;
    // Read after mount (the server has no browser storage), in a callback so rendering stays pure.
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as { at: number; values: Record<string, string> } | null;
        if (saved && Date.now() - saved.at < 24 * 3600_000 && !initialValues.full_name) setDraftSavedAt(new Date(saved.at).toISOString());
        else if (saved && Date.now() - saved.at >= 24 * 3600_000) localStorage.removeItem(DRAFT_KEY);
      } catch { /* storage blocked */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autosave, initialValues.full_name]);
  function saveDraft() {
    if (!autosave || !formRef.current) return;
    const values: Record<string, string> = {};
    for (const element of Array.from(formRef.current.elements)) {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) || !element.name || element.type === "file" || element.type === "hidden") continue;
      if (element instanceof HTMLInputElement && element.type === "checkbox") values[element.name] = element.checked ? "1" : "";
      else values[element.name] = element.value;
    }
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ at: Date.now(), values })); } catch { /* storage full or blocked */ }
  }
  function restoreDraft() {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as { values: Record<string, string> } | null;
      if (!saved || !formRef.current) return;
      for (const [name, value] of Object.entries(saved.values)) {
        const element = formRef.current.elements.namedItem(name);
        if (element instanceof HTMLInputElement && element.type === "checkbox") element.checked = value === "1";
        else if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) element.value = value;
      }
      if (saved.values.proposed_sale_amount) setSaleAmount(saved.values.proposed_sale_amount);
      if (saved.values.proposed_entry) setEntryAmount(saved.values.proposed_entry);
      if (saved.values.proposed_installment_count) setInstallmentCount(saved.values.proposed_installment_count);
      if (saved.values.monthly_income) setIncome(saved.values.monthly_income);
      if (saved.values.product_id !== undefined) setProductId(products.some((item) => item.id === saved.values.product_id) ? saved.values.product_id : "");
      if (saved.values.variant_id !== undefined) setVariantId(saved.values.variant_id);
    } catch { /* ignore */ }
    setDraftSavedAt(null);
  }
  function discardDraft() { if (!window.confirm("Descartar a ficha salva neste aparelho? Não será possível recuperar.")) return; try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } setDraftSavedAt(null); }

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // Unsaved changes: confirm before leaving by a link (menu, Cancelar, Voltar) or closing the tab.
  const dirty = useRef(false);
  const leaving = useRef(false);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty.current && !leaving.current) event.preventDefault(); };
    const onClick = (event: MouseEvent) => {
      if (!dirty.current || leaving.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      if (!window.confirm("Sair sem enviar? Os dados preenchidos nesta ficha serão perdidos.")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
    };
  }, []);

  function fail(text: string, field?: HTMLElement | null) {
    leaving.current = false;
    setMessage(text);
    if (field) {
      // The field may sit in a collapsed section (e.g. "Mudar os meses").
      field.closest("details")?.setAttribute("open", "");
      field.scrollIntoView({ behavior: "smooth", block: "center" });
      field.focus({ preventScroll: true });
    } else {
      requestAnimationFrame(() => errorRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const form = event.currentTarget;
    const cpfInput = form.elements.namedItem("cpf") as HTMLInputElement;
    cpfInput.setCustomValidity(validCpf(cpfInput.value) ? "" : "Informe um CPF válido.");
    if (!form.reportValidity()) return;
    if (entryTooHigh) return fail("A entrada precisa ser menor que o valor da venda.", form.elements.namedItem("proposed_entry") as HTMLElement);

    const data = new FormData(form);
    const localFile = (key: string) => data.get(key) instanceof File && (data.get(key) as File).size > 0;
    const hasFile = (key: string) => localFile(key) || Boolean(phoneFiles[key]);
    const statementKeys = ["bank_statement_1", "bank_statement_2", "bank_statement_3"];
    const sendStatements = !resubmission || statementKeys.some(hasFile);
    const fileFields = [
      ...(!resubmission || hasFile("identity") ? [{ key: "identity", type: "identity" as const, month: null }] : []),
      ...(!resubmission || hasFile("address") ? [{ key: "address", type: "address" as const, month: null }] : []),
      ...(sendStatements ? [1, 2, 3].map((number) => ({ key: `bank_statement_${number}`, type: "bank_statement" as const, month: `${String(data.get(`bank_month_${number}`))}-01` })) : []),
      ...(hasFile("payslip") ? [{ key: "payslip", type: "payslip" as const, month: null }] : []),
      ...(hasFile("other_income") ? [{ key: "other_income", type: "other_income" as const, month: null }] : []),
    ];
    if (sendStatements) {
      const bankMonths = ["bank_month_1", "bank_month_2", "bank_month_3"].map((key) => String(data.get(key)));
      if (new Set(bankMonths).size !== 3) return fail("Escolha três meses diferentes para os extratos bancários.", form.elements.namedItem("bank_month_1") as HTMLElement);
      if (resubmission && !statementKeys.every(hasFile)) return fail("Para trocar os extratos, anexe os três meses.", form.elements.namedItem(statementKeys.find((key) => !hasFile(key))!) as HTMLElement);
    }
    if (!resubmission && !hasFile("payslip") && !hasFile("other_income")) return fail("Anexe um holerite ou outro comprovante de renda.", form.elements.namedItem("payslip") as HTMLElement);

    const files: { key: string; type: ManifestDocument["document_type"]; month: string | null; file: File | null; phone?: PhoneFile }[] = [];
    for (const slot of fileFields) {
      const item = data.get(slot.key);
      const field = form.elements.namedItem(slot.key) as HTMLElement;
      if (!(item instanceof File) || item.size === 0) {
        // No file chosen here: use the photo taken on the phone for this slot.
        if (phoneFiles[slot.key]) { files.push({ key: slot.key, type: slot.type, month: slot.month, file: null, phone: phoneFiles[slot.key] }); continue; }
        return fail(`Anexe o arquivo: ${FILE_LABELS[slot.key]}.`, field);
      }
      if (!allowedTypes.includes(item.type) || item.size > maxFileSize) return fail(`O arquivo de ${FILE_LABELS[slot.key]} precisa ser PDF, JPG ou PNG com até 20 MB.`, field);
      files.push({ key: slot.key, type: slot.type, month: slot.month, file: await compressImage(item) });
    }

    // One key per form instance: retries of this same submission reuse the draft, a new form never does.
    if (!requestKey.current) requestKey.current = crypto.randomUUID();
    data.set("request_key", requestKey.current);
    // Files go straight to private storage; the server action only needs the text fields.
    for (const key of Object.keys(FILE_LABELS)) data.delete(key);
    leaving.current = true;
    setBusy(true);
    setProgress("Salvando os dados do cliente…");

    let draft;
    try {
      draft = await createDraftApplication(data);
    } catch {
      setProgress("");
      setBusy(false);
      return fail("Não foi possível falar com o servidor. O sistema pode ter sido atualizado: recarregue a página (os dados digitados ficam salvos) e envie de novo.");
    }
    if (!draft.ok || !draft.applicationId || !draft.storeId) {
      setProgress("");
      setBusy(false);
      return fail(draft.message ?? "Não foi possível iniciar a solicitação.");
    }
    if (draft.alreadySubmitted) {
      router.push(`/loja/solicitacoes/${draft.applicationId}?enviada=1`);
      return;
    }

    const client = createSupabaseBrowserClient();
    if (!client) {
      setProgress("");
      setBusy(false);
      return fail("O acesso ao armazenamento não está configurado. Procure o administrador.");
    }

    const uploadedPaths: string[] = [];
    const documents: ManifestDocument[] = [];
    try {
      for (const [index, entry] of files.entries()) {
        if (!entry.file && entry.phone) {
          // Already stored by the phone; the server copies it into this application.
          documents.push({ document_type: entry.type, file_name: `foto-celular-${entry.key}.${fileExtension(entry.phone.mime_type)}`, mime_type: entry.phone.mime_type as ManifestDocument["mime_type"], file_size_bytes: entry.phone.file_size_bytes, object_path: entry.phone.object_path, statement_month: entry.month });
          continue;
        }
        if (!entry.file) continue;
        const path = `${draft.storeId}/${draft.applicationId}/${crypto.randomUUID()}.${fileExtension(entry.file.type)}`;
        setProgress(`Enviando documento ${index + 1} de ${files.length}…`);
        const { error } = await client.storage.from(bucket).upload(path, entry.file, {
          cacheControl: "0",
          contentType: entry.file.type,
          upsert: false,
        });
        if (error) throw new Error("Não foi possível enviar um dos documentos. Confira a conexão e tente novamente.");
        uploadedPaths.push(path);
        documents.push({
          document_type: entry.type,
          file_name: entry.file.name,
          mime_type: entry.file.type as ManifestDocument["mime_type"],
          file_size_bytes: entry.file.size,
          object_path: path,
          statement_month: entry.month,
        });
      }

      setProgress("Enviando a solicitação para análise…");
      const result = await submitDraftApplication(draft.applicationId, documents);
      if (!result.ok) throw new Error(result.message ?? "Não foi possível concluir o envio.");
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      router.push(`/loja/solicitacoes/${draft.applicationId}?enviada=1`);
      router.refresh();
    } catch (error) {
      const { data: current } = await client.from("applications").select("status").eq("id", draft.applicationId).maybeSingle();
      if (current?.status === "submitted") {
        router.push(`/loja/solicitacoes/${draft.applicationId}?enviada=1`);
        router.refresh();
        return;
      }
      if (uploadedPaths.length) await client.storage.from(bucket).remove(uploadedPaths);
      fail(error instanceof Error ? error.message : "Falha ao enviar os documentos. Tente novamente.");
    } finally {
      setProgress("");
      setBusy(false);
    }
  }

  const v = (key: keyof InitialValues, fallback = "") => initialValues[key] ?? fallback;

  return <form ref={formRef} className="application-form" onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); formRef.current?.requestSubmit(); } }} onSubmit={handleSubmit} onChange={() => { dirty.current = true; saveDraft(); }}>
    {draftSavedAt && <div className="info-banner" role="status">Há uma ficha não enviada salva neste aparelho ({new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(draftSavedAt))}). <button type="button" className="table-link" onClick={restoreDraft}>Recuperar</button> · <button type="button" className="table-link" onClick={discardDraft}>Descartar</button></div>}
    <fieldset disabled={busy} className="application-fieldset">
      <details open={!focus} className={focus ? "data-sections is-collapsible" : "data-sections"}>
      <summary>Precisa corrigir algum dado do cliente ou da proposta? Abrir os campos</summary>
      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">01</span><div><h2>Dados do cliente</h2><p>Use os dados que constam nos documentos apresentados.</p></div></div>
        <div className="form-grid">
          <div className="form-field"><label htmlFor="full_name">Nome completo</label><input id="full_name" name="full_name" defaultValue={v("full_name")} required minLength={2} maxLength={180} autoComplete="name" /></div>
          <div className="form-field"><label htmlFor="cpf">CPF</label><input id="cpf" name="cpf" defaultValue={maskCpf(v("cpf"))} onChange={(event) => { event.currentTarget.value = maskCpf(event.currentTarget.value); event.currentTarget.setCustomValidity(""); }} onBlur={(event) => { const field = event.currentTarget; const digits = field.value.replace(/\D/g, ""); field.setCustomValidity(digits.length === 11 && !validCpf(digits) ? "CPF inválido: confira os dígitos." : ""); if (digits.length === 11) field.reportValidity(); }} required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} /></div>
          <div className="form-field"><label htmlFor="birth_date">Data de nascimento</label><input id="birth_date" name="birth_date" type="date" defaultValue={v("birth_date")} max={addDays(today, -18 * 365 - 4)} min="1900-01-01" required /></div>
          <div className="form-field"><label htmlFor="phone">Celular com DDD</label><input id="phone" name="phone" type="tel" defaultValue={maskPhone(v("phone"))} onChange={(event) => { event.currentTarget.setCustomValidity(""); masked(maskPhone)(event); }} onBlur={(event) => { const field = event.currentTarget; if (!field.value) return; field.setCustomValidity(validPhone(field.value) ? "" : "Telefone inválido: use DDD + número (celular começa com 9)."); field.reportValidity(); }} required autoComplete="tel" placeholder="(00) 00000-0000" minLength={14} maxLength={15} /><small>Usado pela CredMaisPay para os lembretes de cobrança.</small></div>
          <div className="form-field"><label htmlFor="email">E-mail</label><input id="email" name="email" type="email" defaultValue={v("email")} required autoComplete="email" onBlur={(event) => setEmailHint(emailSuggestion(event.currentTarget.value))} />{emailHint && <small className="field-warning">Quis dizer <button type="button" className="table-link" onClick={() => { const input = formRef.current?.elements.namedItem("email"); if (input instanceof HTMLInputElement) input.value = emailHint; setEmailHint(""); }}>{emailHint}</button>?</small>}</div>
          <div className="form-field"><label htmlFor="occupation">Profissão</label><input id="occupation" name="occupation" defaultValue={v("occupation")} maxLength={120} autoComplete="organization-title" list="occupation-options" /><datalist id="occupation-options">{OCCUPATIONS.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div className="form-field"><label htmlFor="monthly_income">Renda mensal (R$)</label><input id="monthly_income" name="monthly_income" type="number" step="0.01" min="0" defaultValue={v("monthly_income")} onChange={(event) => setIncome(event.target.value)} inputMode="decimal" /></div>
        </div>
      </section>

      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">02</span><div><h2>Endereço</h2><p>Informe o endereço atual do cliente.</p></div></div>
        <div className="form-grid form-grid-address">
          <div className="form-field"><label htmlFor="postal_code">CEP</label><input id="postal_code" name="postal_code" defaultValue={maskCep(v("postal_code"))} onChange={(event) => { masked(maskCep)(event); void fillAddressFromCep(event.currentTarget, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }); }} required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" minLength={9} maxLength={9} /></div>
          <div className="form-field"><label htmlFor="address_line">Rua ou avenida</label><input id="address_line" name="address_line" defaultValue={v("address_line")} required maxLength={180} autoComplete="address-line1" /></div>
          <div className="form-field"><label htmlFor="address_number">Número</label><input id="address_number" name="address_number" defaultValue={v("address_number")} required maxLength={30} /></div>
          <div className="form-field"><label htmlFor="address_complement">Complemento</label><input id="address_complement" name="address_complement" defaultValue={v("address_complement")} maxLength={100} autoComplete="address-line2" /></div>
          <div className="form-field"><label htmlFor="neighborhood">Bairro</label><input id="neighborhood" name="neighborhood" defaultValue={v("neighborhood")} required maxLength={100} /></div>
          <div className="form-field"><label htmlFor="city">Cidade</label><input id="city" name="city" defaultValue={v("city")} required maxLength={100} autoComplete="address-level2" /></div>
          <div className="form-field"><label htmlFor="state">UF</label><input id="state" name="state" defaultValue={v("state")} onChange={(event) => { event.currentTarget.value = event.currentTarget.value.replace(/[^a-z]/gi, "").toUpperCase(); }} required minLength={2} maxLength={2} pattern="[A-Z]{2}" autoComplete="address-level1" placeholder="SP" /></div>
        </div>
      </section>

      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">03</span><div><h2>Proposta de venda</h2><p>O operador poderá aprovar condições diferentes das propostas.</p></div></div>
        <div className="proposal-layout">
          <div className="form-grid">
            {products.length > 0 && <div className="form-field form-field-wide"><label htmlFor="saved_product">Produto salvo (opcional)</label><select id="saved_product" name="product_id" value={productId} onChange={(event) => {
              setProductId(event.target.value);
              setVariantId("");
              const product = products.find((item) => item.id === event.target.value);
              if (!product) return;
              const description = formRef.current?.elements.namedItem("sale_description");
              if (description instanceof HTMLInputElement) description.value = product.name;
              setSaleAmount((product.price_cents / 100).toFixed(2));
              setEntryAmount((product.entry_cents / 100).toFixed(2));
              setInstallmentCount(String(product.installment_count));
              setPaymentFrequency(product.payment_frequency);
            }}><option value="">Escolha para preencher a proposta</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {(product.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</option>)}</select></div>}
            {productVariants.length > 0 && <div className="form-field form-field-wide"><label htmlFor="saved_variant">Variação (tamanho, cor...)</label><select id="saved_variant" name="variant_id" value={variantId} onChange={(event) => {
              setVariantId(event.target.value);
              const variant = productVariants.find((item) => item.id === event.target.value);
              const product = products.find((item) => item.id === productId);
              if (variant?.price_cents) setSaleAmount((variant.price_cents / 100).toFixed(2));
              const description = formRef.current?.elements.namedItem("sale_description");
              if (product && description instanceof HTMLInputElement) description.value = variant ? `${product.name} · ${variant.label}` : product.name;
            }}><option value="">Sem variação</option>{productVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.label}{variant.price_cents ? ` · ${(variant.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""}</option>)}</select></div>}
            <div className="form-field"><label htmlFor="sale_description">Produto ou descrição</label><input id="sale_description" name="sale_description" defaultValue={v("sale_description")} maxLength={240} placeholder="Ex.: óculos completo" /></div>
            <div className="form-field"><label htmlFor="proposed_sale_amount">Valor da venda (R$)</label><input id="proposed_sale_amount" name="proposed_sale_amount" type="number" step="0.01" min="0.01" value={saleAmount} onChange={(event) => setSaleAmount(event.target.value)} required inputMode="decimal" /></div>
            <div className="form-field"><label htmlFor="proposed_entry">Entrada (R$)</label><input id="proposed_entry" name="proposed_entry" type="number" step="0.01" min="0" value={entryAmount} onChange={(event) => setEntryAmount(event.target.value)} inputMode="decimal" aria-invalid={entryTooHigh || undefined} />{entryTooHigh && <small className="field-error">A entrada precisa ser menor que o valor da venda.</small>}</div>
            <div className="form-field"><label htmlFor="proposed_installment_count">Quantidade de parcelas</label><select id="proposed_installment_count" name="proposed_installment_count" value={installmentCount} onChange={(event) => setInstallmentCount(event.target.value)} required>{Array.from({ length: maxInstallments }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}x</option>)}</select></div>
            <div className="form-field"><label htmlFor="proposed_payment_frequency">Frequência de pagamento</label><select id="proposed_payment_frequency" name="proposed_payment_frequency" value={paymentFrequency} onChange={(event) => setPaymentFrequency(event.target.value as PaymentFrequency)} required>
              {PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}
            </select></div>
            <div className="form-field"><label htmlFor="proposed_first_due_on">Vencimento da primeira parcela</label><input id="proposed_first_due_on" name="proposed_first_due_on" type="date" defaultValue={v("proposed_first_due_on", addDays(today, 30))} min={today} required /></div>
          </div>
          <aside className="quote-card" aria-live="polite">
            <small>Estimativa da proposta</small>
            {quote ? <>
              <strong>{count} × {currency.format(quote.installmentCents / 100)}</strong>
              {commissionRateBps > 0 && <dl>
                <div><dt>Loja recebe (venda − comissão de {(commissionRateBps / 100).toFixed(2).replace(".", ",")}%)</dt><dd>{currency.format((saleAmountCents - Math.round(saleAmountCents * commissionRateBps / 10000)) / 100)}</dd></div>
              </dl>}
              <details><summary className="cursor-pointer">Ver cálculo</summary><dl>
                <div><dt>Saldo parcelado</dt><dd>{currency.format((saleAmountCents - entryAmountCents) / 100)}</dd></div>
                <div><dt>Acréscimo por parcela ({(rateBps / 100).toFixed(2).replace(".", ",")}%)</dt><dd>{currency.format(quote.surchargePerInstallmentCents / 100)}</dd></div>
                <div><dt>Total parcelado</dt><dd>{currency.format(quote.totalCents / 100)}</dd></div>
              </dl></details>
              <div className="quote-compare" aria-label="Comparar parcelamentos">{[...new Set([Math.max(1, count - 3), count, Math.min(48, count + 3)])].map((option) => {
                try { const alt = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count: option, rateBps }); return <button key={option} type="button" className={option === count ? "is-active" : ""} onClick={() => setInstallmentCount(String(option))}><strong>{option}x</strong> {currency.format(alt.installmentCents / 100)}</button>; } catch { return null; }
              })}</div>
              {entryForIncome !== null && <p>{entryForIncome <= entryAmountCents
                ? "A parcela cabe em até 30% da renda informada."
                : entryForIncome < saleAmountCents
                  ? `Entrada sugerida para a parcela caber em 30% da renda: ${currency.format(entryForIncome / 100)} (só uma referência; a análise é do operador).`
                  : "Mesmo com entrada, a parcela passa de 30% da renda informada: considere mais parcelas."}</p>}
              <p>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]}. Taxa padrão; o operador confirma os valores finais. A loja recebe em repasses, conforme o cliente paga a entrada e as parcelas à CredMaisPay.</p>
            </> : <p>Preencha o valor da venda, a entrada e as parcelas para ver a estimativa.</p>}
          </aside>
        </div>
        <label className="waiting-check"><input name="customer_waiting" type="checkbox" value="yes" defaultChecked={v("customer_waiting", "yes") === "yes"} /><span><strong>Cliente está aguardando na loja</strong><small>O operador verá esta informação para priorizar a análise.</small></span></label>
      </section>
      </details>

      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">04</span><div><h2>Documentos do cliente</h2><p>{resubmission ? "Anexe só o que o operador pediu. O que não for trocado continua valendo." : "PDF, JPG ou PNG. Máximo de 20 MB por arquivo."}</p></div></div>
        {existingDocuments && existingDocuments.length > 0 && <div className="info-banner"><strong>Já enviados:</strong> {existingDocuments.map((document) => document.detail ? `${document.label} (${document.detail})` : document.label).join(" · ")}. Para trocar os extratos, envie os três meses.</div>}
        {resubmission && requestedDocuments.length > 0 && <div className="form-error">A análise pediu: {requestedDocuments.map((group) => ({ identity: "documento de identidade", address: "comprovante de endereço", bank_statement: "os três extratos", income: "comprovante de renda", other: "outro documento (veja o motivo)" } as Record<string, string>)[group] ?? group).join(", ")}. Os campos pedidos estão destacados.</div>}
        <PhoneUploadPanel onFiles={onPhoneFiles} onModeChange={setUploadMode} slots={phoneSlots} />
        <DocumentChecklist items={[
          { group: "identity", label: "Identidade (RG ou CNH)", slots: ["identity"], all: true },
          { group: "address", label: "Comprovante de endereço", slots: ["address"], all: true },
          { group: "bank_statement", label: "Extratos dos 3 meses", slots: ["bank_statement_1", "bank_statement_2", "bank_statement_3"], all: true },
          { group: "income", label: "Comprovante de renda", slots: ["payslip", "other_income"], all: false },
        ].filter((item) => showDoc(item.group) || (item.group === "income" && showDoc("other"))).map((item) => {
          const has = (slot: string) => Boolean(picked[slot]?.has || phoneFiles[slot]);
          const count = item.slots.filter(has).length;
          // Resubmission: what was not requested is already with the analysis.
          const kept = resubmission && !requested(item.group) && !(item.group === "income" && requested("other"));
          return { label: item.label, done: kept || (item.all ? count === item.slots.length : count > 0), kept, progress: item.all && item.slots.length > 1 ? `${count}/${item.slots.length}` : "", warning: item.slots.map((slot) => picked[slot]?.warning).find(Boolean) ?? "" };
        })} />
        <details open={uploadMode === "here"} className="documents-here"><summary>{uploadMode === "phone" ? "Prefere anexar algum arquivo por aqui? Abrir os campos" : "Anexar arquivos"}</summary><div className="documents-form-grid">
          {showDoc("identity") && <FileField name="identity" label="RG ou CNH" required={uploadMode === "here" && (!resubmission || requested("identity")) && !phoneFiles.identity} phone={Boolean(phoneFiles.identity)} highlight={requested("identity")} onPick={onPick} />}
          {showDoc("address") && <FileField name="address" label="Comprovante de endereço" required={uploadMode === "here" && (!resubmission || requested("address")) && !phoneFiles.address} phone={Boolean(phoneFiles.address)} highlight={requested("address")} onPick={onPick} />}
          {showDoc("bank_statement") && <div className="form-microcopy" style={{ gridColumn: "1 / -1" }}>
            <p>Extratos dos últimos 3 meses ({[1, 2, 3].map((number) => monthLabel(monthBefore(today, number))).join(", ")}). Se um único PDF tiver os 3 meses, anexe o mesmo arquivo nos três campos.</p>
            <details><summary className="cursor-pointer font-semibold">Mudar os meses</summary><div className="inline-actions mt-2">
              {[1, 2, 3].map((number) => <label key={number}>Extrato {number} <input className="month-input" aria-label={`Mês do extrato bancário ${number}`} type="month" name={`bank_month_${number}`} defaultValue={monthBefore(today, number)} max={monthBefore(today, 0)} required /></label>)}
            </div></details>
          </div>}
          {showDoc("bank_statement") && [1, 2, 3].map((number) => <FileField key={number} name={`bank_statement_${number}`} label={`Extrato bancário ${number}`} required={uploadMode === "here" && (!resubmission || requested("bank_statement")) && !phoneFiles[`bank_statement_${number}`]} phone={Boolean(phoneFiles[`bank_statement_${number}`])} highlight={requested("bank_statement")} onPick={onPick} />)}
          {(showDoc("income") || showDoc("other")) && <FileField name="payslip" label="Holerite" hint="Holerite ou outro comprovante: envie pelo menos um." phone={Boolean(phoneFiles.payslip)} highlight={requested("income")} onPick={onPick} />}
          {(showDoc("income") || showDoc("other")) && <FileField name="other_income" label="Outro comprovante de renda" hint="Ex.: extrato de benefício ou declaração." phone={Boolean(phoneFiles.other_income)} highlight={requested("income") || requested("other")} onPick={onPick} />}
        </div></details>
      </section>

      <label className="consent-check"><input name="consent" type="checkbox" value="yes" required /><span>O cliente apresentou documento original com foto e autorizou o envio dos dados e documentos à CredMaisPay para análise, contrato e cobrança desta compra, e o contato por WhatsApp, SMS, e-mail e telefone (<a href="/privacidade" target="_blank" rel="noreferrer" className="underline">Política de privacidade</a>).</span></label>
    </fieldset>
    {message && <div className="form-error" role="alert" ref={errorRef}>{message}</div>}
    <div className="form-submit-row">
      {busy
        ? <button type="button" className="button-secondary" disabled><ArrowLeft size={15} /> Voltar</button>
        : <Link href="/loja/solicitacoes" className="button-secondary"><ArrowLeft size={15} /> Voltar</Link>}
      <div className="submit-action">
        {progress && <span className="upload-progress" role="status"><LoaderCircle size={14} className="spin" />{progress}</span>}
        <button className="button-primary" type="submit" disabled={busy}>{busy ? "Enviando…" : "Enviar para análise"}<ArrowRight size={15} /></button>
      </div>
    </div>
    <p className="privacy-note"><ShieldCheck size={14} /> Os documentos ficam em armazenamento privado e só podem ser acessados pela loja responsável e pela equipe autorizada.</p>
  </form>;
}

const OCCUPATIONS = ["Assalariado(a) CLT", "Autônomo(a)", "Aposentado(a)", "Pensionista", "Servidor(a) público(a)", "Empresário(a)", "MEI", "Comerciante", "Vendedor(a)", "Motorista", "Professor(a)", "Enfermeiro(a)", "Pedreiro", "Eletricista", "Diarista", "Cozinheiro(a)", "Estudante", "Do lar"];
const EMAIL_DOMAINS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br", "yahoo.com", "icloud.com", "live.com", "bol.com.br", "uol.com.br"];

/** Suggests the right domain for common typos (gmial.com → gmail.com). */
function emailSuggestion(value: string) {
  const [user, domain] = value.trim().toLowerCase().split("@");
  if (!user || !domain || EMAIL_DOMAINS.includes(domain)) return "";
  const distance = (a: string, b: string) => {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return rows[a.length][b.length];
  };
  const best = EMAIL_DOMAINS.map((item) => ({ item, score: distance(domain, item) })).sort((a, b) => a.score - b.score)[0];
  return best && best.score > 0 && best.score <= 2 ? `${user}@${best.item}` : "";
}

/** Required documents at a glance: done, kept from the last submission, or missing; photo warnings never block. */
function DocumentChecklist({ items }: { items: { label: string; done: boolean; kept: boolean; progress: string; warning: string }[] }) {
  return <ul className="doc-checklist" aria-label="Documentos exigidos">
    {items.map((item) => <li key={item.label} className={item.done ? "is-done" : ""}>
      {item.done ? <CheckCircle2 size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
      <span>{item.label}{item.progress ? ` · ${item.progress}` : ""}<small>{item.kept ? "Já enviado" : item.done ? "Anexado" : "Falta anexar"}</small>{item.warning && <small className="field-warning">{item.warning}</small>}</span>
    </li>)}
  </ul>;
}

/** "outubro de 2026" for a YYYY-MM month (UTC, so server and browser render the same text). */
const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

function FileField({ name, label, required = false, hint, phone = false, highlight = false, onPick }: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  /** A photo for this slot already arrived from the phone. */
  phone?: boolean;
  /** Requested by the analyst in the last decision. */
  highlight?: boolean;
  /** Tells the checklist whether this slot has a valid file and any photo warning. */
  onPick?: (name: string, has: boolean, warning: string) => void;
}) {
  const [file, setFile] = useState<{ name: string; size: number } | null>(null);
  const [error, setError] = useState("");
  const [quality, setQuality] = useState("");

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const selected = input.files?.[0];
    if (!selected) { setFile(null); setError(""); input.setCustomValidity(""); onPick?.(name, false, ""); return; }
    const problem = !allowedTypes.includes(selected.type) ? "Use PDF, JPG ou PNG." : selected.size > maxFileSize ? "O arquivo passa de 20 MB." : "";
    input.setCustomValidity(problem);
    setError(problem);
    setFile(problem ? null : { name: selected.name, size: selected.size });
    setQuality("");
    onPick?.(name, !problem, "");
    if (!problem && selected.type.startsWith("image/")) void photoQualityWarning(selected).then((warning) => { setQuality(warning); onPick?.(name, true, warning); });
  }

  return <div className={`document-upload ${file || phone ? "has-file" : ""} ${error ? "has-error" : ""} ${highlight ? "is-requested" : ""}`}>
    <label className="upload-label" htmlFor={name}>{label}<span>{highlight ? "Pedido pela análise. " : ""}{phone && !file ? "Recebido pelo celular (pode trocar aqui)." : required ? "Obrigatório." : hint ?? "Opcional."}</span></label>
    <input id={name} name={name} type="file" accept="application/pdf,image/jpeg,image/png" required={required} onChange={onChange} aria-describedby={`${name}-status`} />
    <span id={`${name}-status`} className="upload-status" aria-live="polite">
      {quality && <small className="field-warning">{quality}</small>}
      {error ? error : file ? <><CheckCircle2 size={13} /> <FileText size={13} /> {file.name} · {formatBytes(file.size)}</> : null}
    </span>
  </div>;
}
