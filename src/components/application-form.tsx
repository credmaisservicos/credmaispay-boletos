"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Camera, CheckCircle2, Clock3, FileText, LoaderCircle, ReceiptText, ShieldCheck, UploadCloud } from "lucide-react";
import { createDraftApplication, submitDraftApplication } from "@/app/actions/applications";
import { calculateCommissionChoice } from "@/app/loja/simulador/sale-comparison.mjs";
import { calculateInstallmentTerms, formatInstallmentBreakdown, PAYMENT_FREQUENCY_LABELS, PAYMENT_FREQUENCIES, type PaymentFrequency } from "@/lib/billing/payment-terms";
import { addDays, monthBefore } from "@/lib/ui/dates";
import { formatBytes, maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";
import { validCpf } from "@/lib/validation/cpf";
import { fillAddressFromCep, UFS, validPhone } from "@/lib/ui/cep";
import { parseMoneyCents } from "@/lib/ui/money";
import { customerFieldError, type CheckedField } from "@/lib/ui/field-checks";
import { compressImage, photoQualityWarning } from "@/lib/ui/image";
import { PhoneUploadPanel, type PhoneFile } from "@/components/phone-upload-panel";
import { BuyerCompanyFields } from "@/components/buyer-company-fields";
import { useConfirmation } from "@/components/confirmation-dialog";
import { parseBuyerCompany } from "@/lib/billing/buyer-company";

type InitialValues = Partial<Record<
  "full_name" | "cpf" | "birth_date" | "phone" | "email" | "postal_code" | "address_line" |
  "address_number" | "address_complement" | "neighborhood" | "city" | "state" | "occupation" |
  "monthly_income" | "buyer_type" | "buyer_cnpj" | "buyer_legal_name" | "buyer_address" | "proposed_sale_amount" | "proposed_entry" | "proposed_installment_count" |
  "proposed_payment_frequency" | "proposed_first_due_on" | "sale_description" | "customer_waiting" | "product_id" | "variant_id" | `exp_${string}`, string
>>;

const EXPENSE_FIELDS: [string, string][] = [
  ["moradia", "Moradia (aluguel, condomínio, financiamento)"], ["alimentacao", "Alimentação"], ["servicos", "Água, luz, internet e telefone"], ["transporte", "Transporte"],
  ["saude", "Saúde"], ["educacao", "Educação"], ["pensao", "Pensão"], ["cartoes", "Cartões de crédito"], ["emprestimos", "Empréstimos e consignados"], ["outros", "Outras despesas fixas"],
];

/** `today` is the current date in Brazil, computed on the server so SSR and hydration agree. */
type Props = {
  /** Versioned local draft key, scoped on the server to the authenticated owner and intake origin. */
  draftStorageKey: string;
  returnParam?: string;
  cancelHref?: string;
  requestReason?: string;
  /** Installment limit of the store segment (the database enforces it too). */
  maxInstallments?: number;
  initialRequestKey?: string;
  initialValues?: InitialValues;
  defaultPaymentRatesBps: Record<PaymentFrequency, number>;
  today: string;
  /** CredMaisPay commission on the product, shown so the store sees what it receives. */
  commissionRateBps?: number;
  canIncludeCommission?: boolean;
  savedCommission?: { priceCents: number; rateBps: number };
  /** Documents the analyst asked for (identity, address, bank_statement, income, other). */
  requestedDocuments?: string[];
  /** Resubmission after a request for information: documents already sent stay unless replaced. */
  existingDocuments?: { label: string; detail?: string }[];
  /** Products and plans saved by the store (fill the proposal in one click). */
  products?: { id: string; name: string; price_cents: number; entry_cents: number; installment_count: number; payment_frequency: PaymentFrequency; variants?: { id: string; label: string; price_cents: number | null }[] }[];
  /** Photos already sent by the customer (self-service form), by slot. */
  initialPhoneFiles?: Record<string, PhoneFile>;
  allowCompanyBuyer?: boolean;
  storeSegment?: string | null;
};
type ManifestDocument = {
  document_type: "identity" | "address" | "bank_statement" | "payslip" | "other_income";
  file_name: string;
  mime_type: "application/pdf" | "image/jpeg" | "image/png";
  file_size_bytes: number;
  object_path: string;
  statement_month: string | null;
  additional_statement_months?: string[];
};

const allowedTypes = ["application/pdf", "image/jpeg", "image/png"];
const maxFileSize = 20 * 1024 * 1024;
const maxIdentityFileSize = 15 * 1024 * 1024;
const bucket = "application-documents";
const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const formatQuoteMoney = (cents: number) => currency.format(cents / 100);
const FILE_LABELS: Record<string, string> = {
  identity: "RG ou CNH",
  address: "comprovante de endereço",
  bank_statement_1: "extrato bancário 1",
  bank_statement_2: "extrato bancário 2",
  bank_statement_3: "extrato bancário 3",
  payslip: "holerite",
  other_income: "outro comprovante de renda",
};
const FORM_STEPS = ["Cliente", "Proposta", "Documentos", "Revisão"] as const;
const DOCUMENT_GROUPS = [
  { group: "identity", label: "Identidade (RG ou CNH)", slots: ["identity"], all: true },
  { group: "address", label: "Comprovante de endereço", slots: ["address"], all: true },
  { group: "bank_statement", label: "Extratos dos 3 meses", slots: ["bank_statement_1", "bank_statement_2", "bank_statement_3"], all: true },
  { group: "income", label: "Comprovante de renda", slots: ["payslip", "other_income"], all: false },
];
const COMPANY_REPRESENTATION = { group: "income", label: "Comprovante de poderes de representação", slots: ["other_income"], all: true };
const STATEMENT_LAYOUTS = {
  separate: [[1], [2], [3]],
  recent: [[1, 2], [3]],
  older: [[1], [2, 3]],
  combined: [[1, 2, 3]],
};
const statementSlot = (number: number) => `bank_statement_${number}`;

function canRestoreDraft(savedAt: number) {
  return Number.isFinite(savedAt) && Date.now() - savedAt < 24 * 3600_000;
}

function allowedInstallmentCount(value: string | number | undefined, maximum: number) {
  const count = Number(value ?? 6);
  return String(Math.min(maximum, Math.max(1, Number.isFinite(count) ? Math.trunc(count) : 6)));
}

function fileExtension(mime: string) {
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/jpeg") return "jpg";
  return "png";
}

const masked = (mask: (value: string) => string) => (event: ChangeEvent<HTMLInputElement>) => {
  event.currentTarget.value = mask(event.currentTarget.value);
};

/** Fields kept in the on-device draft: the sale only, no customer data. */
const DRAFT_FIELDS = new Set(["product_id", "variant_id", "sale_description", "customer_waiting", "proposed_sale_amount", "include_commission", "proposed_entry", "proposed_installment_count", "proposed_payment_frequency", "proposed_first_due_on"]);
const draftOnly = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([name]) => DRAFT_FIELDS.has(name)));

export function ApplicationForm({ draftStorageKey, returnParam = "", cancelHref = "/loja/solicitacoes", requestReason, maxInstallments = 12, initialRequestKey, initialValues = {}, defaultPaymentRatesBps, today, commissionRateBps = 0, canIncludeCommission = false, savedCommission, existingDocuments, requestedDocuments = [], products = [], initialPhoneFiles, allowCompanyBuyer = false, storeSegment }: Props) {
  const resubmission = Boolean(existingDocuments);
  const initialBuyerType = initialValues.buyer_type ?? "individual";
  const [buyerType, setBuyerType] = useState(initialBuyerType);
  const company = buyerType === "company";
  const saleExample = storeSegment === "otica" ? "Ex.: armação + lentes multifocais com antirreflexo"
    : storeSegment === "pneus" ? "Ex.: 4 pneus 205/55 R16 91V + montagem"
      : "Ex.: produto, quantidade e serviço incluído";
  const [statementLayout, setStatementLayout] = useState<keyof typeof STATEMENT_LAYOUTS>("separate");
  const statementGroups = STATEMENT_LAYOUTS[statementLayout];
  const statementKeys = statementGroups.map(([first]) => statementSlot(first));
  const pdfSlots = statementGroups.filter((group) => group.length > 1).map(([first]) => statementSlot(first));
  const documentGroups = DOCUMENT_GROUPS.map((group) => group.group === "bank_statement" ? { ...group, slots: statementKeys } : company && group.group === "income" ? COMPANY_REPRESENTATION : group);
  const router = useRouter();
  const requestKey = useRef(initialRequestKey ?? "");
  const errorRef = useRef<HTMLDivElement>(null);
  const dirty = useRef(false);
  const changeFrame = useRef<number | null>(null);
  const leaving = useRef(false);
  const { ask, dialog } = useConfirmation();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  // Per-file state while sending (the storage client gives no byte progress): queued, sending, sent.
  const [sendState, setSendState] = useState<Record<string, SendState>>({});
  const [message, setMessage] = useState("");
  const [activeStep, setActiveStep] = useState(resubmission && requestedDocuments.length > 0 ? 2 : 0);
  const [reviewReady, setReviewReady] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [sectionComplete, setSectionComplete] = useState([false, false]);
  const [draftRestored, setDraftRestored] = useState(false);
  // Photos received from the phone (QR code), by file slot.
  const [phoneFiles, setPhoneFiles] = useState<Record<string, PhoneFile>>(initialPhoneFiles ?? {});
  const phoneFilesSignature = useRef("");
  const prefilledPhoneFiles = buyerType === initialBuyerType ? initialPhoneFiles : undefined;
  // Photos already received with a self-service form stay; new phone photos are added on top.
  const onPhoneFiles = useCallback((files: Record<string, PhoneFile>) => {
    const signature = JSON.stringify(Object.entries(files).map(([slot, file]) => [slot, file.object_path]).sort());
    if (signature === phoneFilesSignature.current) return;
    phoneFilesSignature.current = signature;
    setPhoneFiles({ ...(prefilledPhoneFiles ?? {}), ...files });
    setReviewReady(false);
    if (Object.keys(files).length) dirty.current = true;
  }, [prefilledPhoneFiles]);
  const [uploadMode, setUploadMode] = useState<"here" | "phone">("here");
  // Files chosen on this device, by slot, with the photo warning (feeds the document checklist).
  const [picked, setPicked] = useState<Record<string, { has: boolean; warning: string; invalid: boolean; mime?: string }>>({});
  const onPick = useCallback((name: string, has: boolean, warning: string, invalid = false, mime?: string) => setPicked((current) => ({ ...current, [name]: { has, warning, invalid, mime } })), []);
  const requested = (group: string) => requestedDocuments.includes(group);
  // Resubmission with specific documents requested: show only those (data sections stay collapsed).
  const focus = resubmission && requestedDocuments.length > 0;
  const showDoc = (group: string) => !focus || requested(group);
  const phoneSlots = focus || statementLayout !== "separate" ? [
    ...(showDoc("identity") ? ["identity"] : []), ...(showDoc("address") ? ["address"] : []),
    ...(showDoc("bank_statement") ? statementKeys : []),
    ...(showDoc("income") || showDoc("other") ? [company ? "other_income" : "payslip"] : []),
  ] : undefined;
  const formRef = useRef<HTMLFormElement>(null);
  const refreshForm = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    const values: Record<string, string> = {};
    for (const [name, value] of new FormData(form)) if (typeof value === "string") values[name] = value;
    setFormValues(values);
    setSectionComplete([0, 1].map((step) => {
      const fields = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(`[data-form-step="${step}"] input, [data-form-step="${step}"] select`);
      return Array.from(fields).every((field) => field.validity.valid) && (step !== 0 || (validCpf(values.cpf ?? "") && validPhone(values.phone ?? "") && (!values.buyer_type || parseBuyerCompany(values).ok)));
    }));
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(refreshForm);
    return () => { cancelAnimationFrame(frame); if (changeFrame.current !== null) cancelAnimationFrame(changeFrame.current); changeFrame.current = null; };
  }, [refreshForm]);

  function openStep(step: number) {
    setActiveStep(step);
    requestAnimationFrame(() => {
      const heading = formRef.current?.querySelector<HTMLElement>(`#application-step-${step} > summary`);
      heading?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
      heading?.focus({ preventScroll: true });
    });
  }

  function continueStep(step: number) {
    if (step === 0 && formRef.current) {
      const cpf = formRef.current.elements.namedItem("cpf") as HTMLInputElement;
      const phone = formRef.current.elements.namedItem("phone") as HTMLInputElement;
      cpf.setCustomValidity(validCpf(cpf.value) ? "" : "Informe um CPF válido.");
      phone.setCustomValidity(validPhone(phone.value) ? "" : "Informe um telefone válido com DDD.");
      const companyData = new FormData(formRef.current);
      if (companyData.has("buyer_type")) {
        const buyer = parseBuyerCompany(Object.fromEntries([...companyData].filter((entry): entry is [string, string] => typeof entry[1] === "string")));
        if (!buyer.ok) { fail(buyer.message, formRef.current.elements.namedItem(buyer.field) as HTMLElement); return; }
      }
    }
    const section = formRef.current?.querySelector(`[data-form-step="${step}"]`);
    const invalid = Array.from(section?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select") ?? []).find((field) => !field.validity.valid);
    if (invalid) { fail(invalid.validationMessage, invalid); return; }
    if (step === 1 && entryTooHigh) { fail("A entrada precisa ser menor que o valor da venda.", formRef.current?.elements.namedItem("proposed_entry") as HTMLElement); return; } if (step === 1 && entryMissing) { fail("Informe o valor da entrada ou escolha Sem entrada.", formRef.current?.elements.namedItem("proposed_entry") as HTMLElement); return; }
    if (step === 1 && commissionError) { fail(commissionError, formRef.current?.elements.namedItem("proposed_sale_amount") as HTMLElement); return; }
    refreshForm();
    openStep(step + 1);
  }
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
  const [includeCommission, setIncludeCommission] = useState(Boolean(savedCommission));
  const priceLocked = resubmission && Boolean(savedCommission);
  const canChooseCommission = !resubmission && (Boolean(savedCommission) || (canIncludeCommission && commissionRateBps > 0));
  const [entryAmount, setEntryAmount] = useState(initialValues.proposed_entry ?? "0");
  // Not every sale has an entry: "Sem entrada" sends 0 and the sale goes straight to the carnet after the contract.
  const [hasEntry, setHasEntry] = useState(parseMoneyCents(initialValues.proposed_entry ?? "0") > 0);
  const [installmentCount, setInstallmentCount] = useState(allowedInstallmentCount(initialValues.proposed_installment_count, maxInstallments));
  // Product sold (stock goes down when the sale is completed); only products of the store are listed.
  const [productId, setProductId] = useState(products.some((item) => item.id === initialValues.product_id) ? initialValues.product_id! : "");
  const [variantId, setVariantId] = useState(initialValues.variant_id ?? "");
  const productVariants = products.find((item) => item.id === productId)?.variants ?? [];
  const [paymentFrequency, setPaymentFrequency] = useState<PaymentFrequency>(
    PAYMENT_FREQUENCIES.find((frequency) => frequency === initialValues.proposed_payment_frequency) ?? "monthly",
  );
  const cashPriceCents = parseMoneyCents(saleAmount);
  const usesSavedPrice = savedCommission && savedCommission.priceCents === cashPriceCents;
  const quotedCommissionBps = includeCommission && usesSavedPrice ? savedCommission.rateBps : commissionRateBps;
  const commission = calculateCommissionChoice(cashPriceCents, quotedCommissionBps, includeCommission);
  const commissionError = includeCommission && (!commission?.commissionCents || (!canIncludeCommission && !usesSavedPrice))
    ? "Não foi possível incluir a comissão neste preço. Confira o valor ou desmarque a opção."
    : null;
  const saleAmountCents = includeCommission ? commission?.customerPriceCents ?? 0 : cashPriceCents;
  const entryAmountCents = parseMoneyCents(entryAmount || "0");
  const count = Number(installmentCount);
  const rateBps = defaultPaymentRatesBps[paymentFrequency];
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try {
    if (!commissionError) quote = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count, rateBps });
  } catch { /* Inputs are incomplete while the store fills the form. */ }
  const entryTooHigh = cashPriceCents > 0 && entryAmountCents >= cashPriceCents; const entryMissing = hasEntry && !(entryAmountCents > 0);
  // Informative only: entry that keeps the installment (as a monthly amount) within 30% of the declared income.
  const [income, setIncome] = useState(initialValues.monthly_income ?? "");
  const incomeCents = parseMoneyCents(income || "0");
  const perMonth = { monthly: 1, fortnightly: 26 / 12, weekly: 52 / 12 }[paymentFrequency];
  const maxInstallmentCents = Math.floor(incomeCents * 0.3 / perMonth);
  // installment = ceil((sale - entry + surcharge × n) / n) <= max  <=>  entry >= sale + surcharge × n - max × n
  const entryForIncome = !company && quote && incomeCents > 0 ? Math.max(0, saleAmountCents + quote.surchargePerInstallmentCents * count - maxInstallmentCents * count) : null;

  useEffect(() => {
    // Older versions kept the draft key in sessionStorage, which could reuse another customer's draft.
    try { sessionStorage.removeItem("credmaispay-draft-key"); } catch { /* storage unavailable */ }
  }, []);

  // Unidentified legacy drafts stay untouched; their ownership cannot be established.
  const DRAFT_KEY = draftStorageKey;
  // The store computer can be shared: the device draft keeps only the sale, never who the customer is (LGPD).
  const autosave = !initialRequestKey;
  const [initial] = useState(initialValues);
  useEffect(() => {
    if (!autosave) return;
    // Read after mount (the server has no browser storage), in a callback so rendering stays pure.
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as { at: number; values: Record<string, string> } | null;
        // Drafts saved by older versions held personal data: keep only the sale fields.
        if (saved && Object.keys(saved.values).some((name) => !DRAFT_FIELDS.has(name))) { saved.values = draftOnly(saved.values); localStorage.setItem(DRAFT_KEY, JSON.stringify(saved)); }
        if (saved && !canRestoreDraft(saved.at)) localStorage.removeItem(DRAFT_KEY);
        else if (saved && (!initial.full_name || Object.entries(saved.values).some(([name, value]) => value && name in initial && value !== (initial as Record<string, string | undefined>)[name]))) setDraftSavedAt(new Date(saved.at).toISOString());
      } catch { /* storage blocked */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autosave, initial, DRAFT_KEY]);
  // "Rascunho salvo há Xs": the existing on-device draft (there is no partial draft on the server before sending).
  const [localSavedAt, setLocalSavedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  function saveDraft() {
    if (!autosave || !formRef.current) return;
    const values: Record<string, string> = {};
    for (const element of Array.from(formRef.current.elements)) {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) || !DRAFT_FIELDS.has(element.name) || element.type === "file" || element.type === "hidden") continue;
      if (element instanceof HTMLInputElement && element.type === "checkbox") values[element.name] = element.checked ? "1" : "";
      else values[element.name] = element.value;
    }
    const at = Date.now();
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ at, values })); setLocalSavedAt(at); setClock(at); } catch { /* storage full or blocked */ }
  }
  useEffect(() => {
    if (localSavedAt === null) return;
    const timer = window.setInterval(() => setClock(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [localSavedAt]);
  const savedSeconds = localSavedAt === null ? null : Math.max(0, Math.round((clock - localSavedAt) / 1000));
  // Inline checks of CPF, phone and CEP: shown after the first blur, then updated while typing.
  const [checks, setChecks] = useState<Partial<Record<CheckedField, string>>>({});
  const [cepLookup, setCepLookup] = useState<"" | "loading" | "found" | "missing">("");
  function checkField(field: HTMLInputElement, blurred: boolean) {
    const name = field.name as CheckedField;
    if (!blurred && checks[name] === undefined) return;
    const error = customerFieldError(name, field.value);
    field.setCustomValidity(error);
    setChecks((current) => current[name] === error ? current : { ...current, [name]: error });
  }
  const describedBy = (name: CheckedField, extra?: string) => [extra, `${name}-check`].filter(Boolean).join(" ");
  const ariaInvalid = (name: CheckedField) => checks[name] ? true : undefined;
  function markChanged() {
    dirty.current = true;
    setReviewReady(false);
    if (changeFrame.current !== null) return;
    changeFrame.current = requestAnimationFrame(() => { changeFrame.current = null; refreshForm(); saveDraft(); });
  }
  function changeBuyerType(type: string) {
    if (type === buyerType) return;
    if (Object.values(picked).some(file => file.has) || Object.keys(phoneFiles).length) {
      setMessage("O tipo de comprador mudou. Confira os documentos desta proposta na etapa Documentos.");
    }
    setBuyerType(type);
    setPhoneFiles(type === initialBuyerType ? initialPhoneFiles ?? {} : {});
    phoneFilesSignature.current = "";
    setPicked({});
    setUploadMode("here");
    markChanged();
  }
  function restoreDraft() {
    try {
      const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as { at: number; values: Record<string, string> } | null;
      if (!saved || !formRef.current || !canRestoreDraft(saved.at)) return;
      for (const [name, value] of Object.entries(draftOnly(saved.values))) {
        if (priceLocked && name === "proposed_sale_amount") continue;
        const element = formRef.current.elements.namedItem(name);
        if (name === "include_commission") {
          if (canChooseCommission) setIncludeCommission(value === "1");
        } else if (element instanceof HTMLInputElement && element.type === "checkbox") element.checked = value === "1";
        else if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) { element.value = value; element.setCustomValidity(""); }
      }
      if (saved.values.proposed_sale_amount && !priceLocked) setSaleAmount(saved.values.proposed_sale_amount);
      if (saved.values.proposed_entry) { setEntryAmount(saved.values.proposed_entry); setHasEntry(parseMoneyCents(saved.values.proposed_entry) > 0); }
      if (saved.values.proposed_installment_count) setInstallmentCount(allowedInstallmentCount(saved.values.proposed_installment_count, maxInstallments));
      setPaymentFrequency(PAYMENT_FREQUENCIES.find((frequency) => frequency === saved.values.proposed_payment_frequency) ?? "monthly");
      if (saved.values.product_id !== undefined) setProductId(products.some((item) => item.id === saved.values.product_id) ? saved.values.product_id : "");
      if (saved.values.variant_id !== undefined) setVariantId(saved.values.variant_id);
      const consent = formRef.current.elements.namedItem("consent");
      if (consent instanceof HTMLInputElement) consent.checked = false;
      dirty.current = true;
      setReviewReady(false);
      setDraftRestored(true);
      openStep(1);
      requestAnimationFrame(refreshForm);
    } catch { /* ignore */ }
    setDraftSavedAt(null);
  }
  function discardDraft() {
    ask({ title: "Descartar rascunho?", detail: "A venda salva neste aparelho será apagada.", label: "Descartar rascunho", onConfirm: () => {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      setDraftSavedAt(null);
      setLocalSavedAt(null);
    } });
  }

  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  // Unsaved changes: confirm before leaving by a link (menu, Cancelar, Voltar) or closing the tab.
  useEffect(() => {
    let continuing = false;
    const continueWith = (action: () => void) => () => {
      continuing = true;
      try { action(); } finally { continuing = false; }
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current && !leaving.current && !continuing && !document.documentElement.hasAttribute("data-unit-switch-confirmed")) event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (!dirty.current || leaving.current || continuing || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download") || anchor.getAttribute("href")?.startsWith("#")) return;
      event.preventDefault();
      event.stopPropagation();
      ask({ title: "Sair sem enviar?", detail: "Os dados preenchidos nesta ficha serão perdidos.", label: "Sair da ficha", onConfirm: continueWith(() => anchor.click()) });
    };
    // Switching unit from the menu is a form (Server Action), not a link: ask before it changes the unit of this tab.
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!dirty.current || leaving.current || continuing || event.defaultPrevented || !(form instanceof HTMLFormElement) || !form.matches("[data-unit-switch]")) return;
      event.preventDefault();
      event.stopPropagation();
      ask({ title: "Trocar de unidade sem enviar?", detail: "Os dados e anexos desta ficha serão perdidos.", label: "Trocar de unidade", onConfirm: continueWith(() => form.requestSubmit(event.submitter ?? undefined)) });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
    };
  }, [ask]);

  function fail(text: string, field?: HTMLElement | null) {
    leaving.current = false;
    setMessage(text);
    if (field) {
      // The field may sit in a collapsed section (e.g. "Mudar os meses").
      const step = field.closest<HTMLElement>("[data-form-step]")?.dataset.formStep;
      if (step !== undefined) setActiveStep(Number(step));
      requestAnimationFrame(() => {
        let parent = field.parentElement;
        while (parent && parent !== formRef.current) {
          if (parent instanceof HTMLDetailsElement) parent.open = true;
          parent = parent.parentElement;
        }
        field.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "center" });
        field.focus({ preventScroll: true });
        if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.reportValidity();
      });
    } else {
      requestAnimationFrame(() => {
        errorRef.current?.focus({ preventScroll: true });
        errorRef.current?.scrollIntoView({ behavior: "auto", block: "center" });
      });
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setMessage("");
    const form = event.currentTarget;
    const cpfInput = form.elements.namedItem("cpf") as HTMLInputElement;
    cpfInput.setCustomValidity(validCpf(cpfInput.value) ? "" : "Informe um CPF válido.");
    const phoneInput = form.elements.namedItem("phone") as HTMLInputElement;
    phoneInput.setCustomValidity(validPhone(phoneInput.value) ? "" : "Informe um telefone válido com DDD.");
    const invalid = Array.from(form.elements).find((field) => (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) && !field.validity.valid) as HTMLInputElement | HTMLSelectElement | undefined;
    if (invalid) { fail(invalid.validationMessage, invalid); return; }
    if (entryTooHigh) return fail("A entrada precisa ser menor que o valor da venda.", form.elements.namedItem("proposed_entry") as HTMLElement); if (entryMissing) return fail("Informe o valor da entrada ou escolha Sem entrada.", form.elements.namedItem("proposed_entry") as HTMLElement);
    if (commissionError) return fail(commissionError, form.elements.namedItem("proposed_sale_amount") as HTMLElement);
    if (!Number.isInteger(count) || count < 1 || count > maxInstallments) return fail(`Escolha de 1 a ${maxInstallments} parcelas.`, form.elements.namedItem("proposed_installment_count") as HTMLElement);

    const data = new FormData(form);
    if (data.has("buyer_type")) {
      const buyer = parseBuyerCompany(Object.fromEntries([...data].filter((entry): entry is [string, string] => typeof entry[1] === "string")));
      if (!buyer.ok) return fail(buyer.message, form.elements.namedItem(buyer.field) as HTMLElement);
    }
    const localFile = (key: string) => data.get(key) instanceof File && (data.get(key) as File).size > 0;
    const hasFile = (key: string) => localFile(key) || Boolean(phoneFiles[key]);
    const sendStatements = !resubmission || statementKeys.some(hasFile);
    const fileFields: { key: string; type: ManifestDocument["document_type"]; month: string | null; additionalMonths?: string[] }[] = [
      ...(!resubmission || hasFile("identity") ? [{ key: "identity", type: "identity" as const, month: null }] : []),
      ...(!resubmission || hasFile("address") ? [{ key: "address", type: "address" as const, month: null }] : []),
      ...(sendStatements ? statementGroups.map(([first, ...other]) => ({
        key: statementSlot(first), type: "bank_statement" as const, month: `${String(data.get(`bank_month_${first}`))}-01`,
        additionalMonths: other.map((month) => `${String(data.get(`bank_month_${month}`))}-01`),
      })) : []),
      ...(!company && hasFile("payslip") ? [{ key: "payslip", type: "payslip" as const, month: null }] : []),
      ...(hasFile("other_income") ? [{ key: "other_income", type: "other_income" as const, month: null }] : []),
    ];
    if (sendStatements) {
      const bankMonths = ["bank_month_1", "bank_month_2", "bank_month_3"].map((key) => String(data.get(key)));
      if (new Set(bankMonths).size !== 3) return fail("Escolha três meses diferentes para os extratos bancários.", form.elements.namedItem("bank_month_1") as HTMLElement);
      if (resubmission && !statementKeys.every(hasFile)) return fail("Para trocar os extratos, anexe os três meses.", form.elements.namedItem(statementKeys.find((key) => !hasFile(key))!) as HTMLElement);
    }
    if (!resubmission && !hasFile("other_income") && (company || !hasFile("payslip"))) return fail(company ? "Anexe o comprovante de poderes de representação." : "Anexe um holerite ou outro comprovante de renda.", form.elements.namedItem(company ? "other_income" : "payslip") as HTMLElement);
    const missingRequested = documentGroups.find((item) => (requested(item.group) || (item.group === "income" && requested("other"))) && !(item.all ? item.slots.every(hasFile) : item.slots.some(hasFile)));
    if (missingRequested) return fail(`Anexe o documento pedido: ${missingRequested.label}.`, form.elements.namedItem(missingRequested.slots.find((slot) => !hasFile(slot)) ?? missingRequested.slots[0]) as HTMLElement);

    const files: (typeof fileFields[number] & { file: File | null; phone?: PhoneFile })[] = [];
    for (const slot of fileFields) {
      const item = data.get(slot.key);
      const field = form.elements.namedItem(slot.key) as HTMLElement;
      const phoneFile = phoneFiles[slot.key];
      const mime = item instanceof File && item.size ? item.type : phoneFile?.mime_type;
      if (mime && slot.additionalMonths?.length && mime !== "application/pdf") return fail("Use um PDF para anexar mais de um mês no mesmo arquivo.", field);
      if (!(item instanceof File) || item.size === 0) {
        // No file chosen here: use the photo taken on the phone for this slot.
        if (phoneFile) { files.push({ ...slot, file: null, phone: phoneFile }); continue; }
        return fail(`Anexe o arquivo: ${FILE_LABELS[slot.key]}.`, field);
      }
      const maxSize = slot.key === "identity" ? maxIdentityFileSize : maxFileSize;
      const sizeLabel = slot.key === "identity" ? "15 MiB" : "20 MB";
      const label = company && slot.key === "other_income" ? COMPANY_REPRESENTATION.label.toLowerCase() : FILE_LABELS[slot.key];
      if (!allowedTypes.includes(item.type) || item.size > maxSize) return fail(`O arquivo de ${label} precisa ser PDF, JPG ou PNG com até ${sizeLabel}.`, field);
      files.push({ ...slot, file: item });
    }

    if (!reviewReady || activeStep !== 3) {
      refreshForm();
      setReviewReady(true);
      openStep(3);
      return;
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
    let browserModule: typeof import("@/lib/supabase/client");
    try {
      [draft, browserModule] = await Promise.all([createDraftApplication(data), import("@/lib/supabase/client")]);
    } catch {
      setProgress("");
      setBusy(false);
      return fail("Não foi possível falar com o servidor. Confira a internet e toque em enviar de novo: os dados e os arquivos continuam na tela. Se a página for recarregada, só os valores da venda ficam salvos.");
    }
    if (!draft.ok || !draft.applicationId || !draft.storeId) {
      setProgress("");
      setBusy(false);
      return fail(draft.message ?? "Não foi possível iniciar a solicitação.");
    }
    const submittedHref = `/loja/solicitacoes/${draft.applicationId}?enviada=1${returnParam ? `&${returnParam}` : ""}`;
    if (draft.alreadySubmitted) {
      router.push(submittedHref);
      return;
    }

    const client = browserModule.createSupabaseBrowserClient();
    if (!client) {
      setProgress("");
      setBusy(false);
      return fail("O acesso ao armazenamento não está configurado. Procure o administrador.");
    }

    const uploadedPaths: string[] = [];
    const documents: ManifestDocument[] = [];
    setSendState(Object.fromEntries(files.filter((entry) => entry.file).map((entry) => [entry.key, "fila" as const])));
    try {
      for (const [index, entry] of files.entries()) {
        if (!entry.file && entry.phone) {
          // Already stored by the phone; the server copies it into this application.
          documents.push({ document_type: entry.type, file_name: `documento-celular-${entry.key}.${fileExtension(entry.phone.mime_type)}`, mime_type: entry.phone.mime_type as ManifestDocument["mime_type"], file_size_bytes: entry.phone.file_size_bytes, object_path: entry.phone.object_path, statement_month: entry.month, additional_statement_months: entry.additionalMonths });
          continue;
        }
        if (!entry.file) continue;
        entry.file = await compressImage(entry.file);
        const path = `${draft.storeId}/${draft.applicationId}/${crypto.randomUUID()}.${fileExtension(entry.file.type)}`;
        setProgress(`Enviando documento ${index + 1} de ${files.length}…`);
        setSendState((current) => ({ ...current, [entry.key]: "enviando" }));
        const { error } = await client.storage.from(bucket).upload(path, entry.file, {
          cacheControl: "0",
          contentType: entry.file.type,
          upsert: false,
        });
        if (error) throw new Error("Não foi possível enviar um dos documentos. Confira a conexão e tente novamente.");
        uploadedPaths.push(path);
        setSendState((current) => ({ ...current, [entry.key]: "enviado" }));
        documents.push({
          document_type: entry.type,
          file_name: entry.file.name,
          mime_type: entry.file.type as ManifestDocument["mime_type"],
          file_size_bytes: entry.file.size,
          object_path: path,
          statement_month: entry.month,
          additional_statement_months: entry.additionalMonths,
        });
      }

      setProgress("Enviando a solicitação para análise…");
      const result = await submitDraftApplication(draft.applicationId, documents);
      if (!result.ok) throw new Error(result.message ?? "Não foi possível concluir o envio.");
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
      router.push(submittedHref);
      router.refresh();
    } catch (error) {
      const { data: current } = await client.from("applications").select("status").eq("id", draft.applicationId).maybeSingle();
      if (current?.status === "submitted") {
        router.push(submittedHref);
        router.refresh();
        return;
      }
      if (uploadedPaths.length) await client.storage.from(bucket).remove(uploadedPaths);
      setSendState({});
      fail(error instanceof Error ? error.message : "Falha ao enviar os documentos. Tente novamente.");
    } finally {
      setProgress("");
      setBusy(false);
    }
  }

  const v = (key: keyof InitialValues, fallback = "") => initialValues[key] ?? fallback;
  const documentItems = documentGroups.filter((item) => showDoc(item.group) || (item.group === "income" && showDoc("other"))).map((item) => {
    const attached = item.slots.filter((slot) => Boolean(picked[slot]?.has || phoneFiles[slot])).length;
    const kept = resubmission && attached === 0 && !requested(item.group) && !(item.group === "income" && requested("other"));
    const needsPdf = item.group === "bank_statement" && statementGroups.some(([first, ...other]) => {
      const slot = statementSlot(first);
      const mime = picked[slot]?.mime ?? phoneFiles[slot]?.mime_type;
      return other.length > 0 && Boolean(mime) && mime !== "application/pdf";
    });
    return { label: item.label, done: !needsPdf && !item.slots.some((slot) => picked[slot]?.invalid) && (kept || (item.all ? attached === item.slots.length : attached > 0)), kept, progress: item.all && item.slots.length > 1 ? `${attached}/${item.slots.length}` : "", warning: needsPdf ? "Use um PDF para anexar mais de um mês no mesmo arquivo." : item.slots.map((slot) => picked[slot]?.warning).find(Boolean) ?? "" };
  });
  const bankMonths = [1, 2, 3].map((number) => formValues[`bank_month_${number}`]);
  const documentsComplete = documentItems.every((item) => item.done) && (!showDoc("bank_statement") || (bankMonths.every((month) => Boolean(month) && month <= monthBefore(today, 0)) && new Set(bankMonths).size === 3));
  const completedSteps = [sectionComplete[0], sectionComplete[1] && Boolean(quote) && !entryTooHigh, documentsComplete, reviewReady && formValues.consent === "yes"];
  const completedCount = completedSteps.filter(Boolean).length;

  return <form ref={formRef} noValidate className="application-form" onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") { event.preventDefault(); formRef.current?.requestSubmit(); } }} onSubmit={handleSubmit} onChange={(event) => { if (event.target instanceof HTMLInputElement && event.target.name === "consent") { dirty.current = true; refreshForm(); saveDraft(); } else markChanged(); }}>
    {dialog}
    {draftSavedAt && <div className="info-banner" role="status">Há uma venda não enviada salva neste aparelho, sem os dados do cliente ({new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(draftSavedAt))}). <button type="button" className="table-link" onClick={restoreDraft}>Recuperar</button> · <button type="button" className="table-link" onClick={discardDraft}>Descartar</button></div>}
    {draftRestored && <div className="info-banner" role="status">Ficha recuperada. Confira: {count} parcelas · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · venda de {currency.format(saleAmountCents / 100)} · entrada de {currency.format(entryAmountCents / 100)}. O limite desta loja é {maxInstallments} parcelas. Anexe novamente os arquivos deste aparelho.</div>}
    <div className="lv-wizard">
    <div className="lv-wizard-main">
    <fieldset disabled={busy} className="application-fieldset">
      <nav className="application-journey" aria-label="Etapas da solicitação">
        <p>{completedCount} de 4 etapas completas <span>Os dados ficam preservados ao mudar de etapa.</span>{savedSeconds !== null && <span className="lv-draft-saved"><CheckCircle2 size={13} aria-hidden /> Venda salva neste aparelho (sem dados pessoais ou anexos) {savedSeconds < 5 ? "agora" : savedSeconds < 60 ? `há ${savedSeconds}s` : `há ${Math.floor(savedSeconds / 60)} min`}</span>}</p>
        <progress max={4} value={completedCount} aria-label={`${completedCount} de 4 etapas completas`} />
        <ol>{FORM_STEPS.map((label, index) => <li key={label}><button type="button" className={completedSteps[index] ? "is-done" : undefined} aria-current={activeStep === index ? "step" : undefined} onClick={() => index === 3 && !reviewReady ? formRef.current?.requestSubmit() : openStep(index)}><span>{completedSteps[index] ? <CheckCircle2 size={18} aria-label="Completa" /> : index + 1}</span>{label}<small>{completedSteps[index] ? "Completa" : "Pendente"}</small></button></li>)}</ol>
      </nav>
      <details id="application-step-0" data-form-step="0" open={activeStep === 0} className="application-stage">
      <summary onClick={(event) => { event.preventDefault(); openStep(0); }}><span>1. Cliente</span><small>{completedSteps[0] ? "Dados preenchidos · editar" : "Dados pessoais e endereço"}</small></summary>
      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">01</span><div><h2>{company ? "Empresa compradora e representante" : "Dados do cliente"}</h2><p>Use os dados que constam nos documentos apresentados.</p></div></div>
        <div className="form-grid">
          {allowCompanyBuyer && <>
            <div className="form-field form-field-wide"><label htmlFor="buyer-type">Tipo de comprador</label>
              <select id="buyer-type" name="buyer_type" value={buyerType} disabled={resubmission} onChange={event => changeBuyerType(event.currentTarget.value)}>
                <option value="company">Empresa compradora</option><option value="individual">Pessoa física</option>
              </select>
              {resubmission && <input type="hidden" name="buyer_type" value={buyerType} />}
            </div>
            {company && <BuyerCompanyFields prefix="buyer-company" values={initialValues} readOnly={resubmission} />}
          </>}
          <div className="form-field form-field-wide"><label htmlFor="full_name">{company ? "Nome completo do representante" : "Nome completo"}</label><input id="full_name" name="full_name" defaultValue={v("full_name")} required minLength={2} maxLength={180} autoComplete="name" /></div>
          <div className="form-field"><label htmlFor="cpf">{company ? "CPF do representante" : "CPF"}</label><input id="cpf" name="cpf" defaultValue={maskCpf(v("cpf"))} onChange={(event) => { event.currentTarget.value = maskCpf(event.currentTarget.value); event.currentTarget.setCustomValidity(""); checkField(event.currentTarget, false); }} onBlur={(event) => checkField(event.currentTarget, true)} required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} aria-invalid={ariaInvalid("cpf")} aria-describedby={describedBy("cpf")} /><FieldCheck id="cpf-check" error={checks.cpf} ok="CPF válido" /></div>
          <div className="form-field"><label htmlFor="birth_date">Data de nascimento</label><input id="birth_date" name="birth_date" type="date" defaultValue={v("birth_date")} max={addDays(today, -18 * 365 - 4)} min="1900-01-01" required /></div>
          <div className="form-field"><label htmlFor="phone">Celular com DDD</label><input id="phone" name="phone" type="tel" defaultValue={maskPhone(v("phone"))} onChange={(event) => { event.currentTarget.setCustomValidity(""); masked(maskPhone)(event); checkField(event.currentTarget, false); }} onBlur={(event) => checkField(event.currentTarget, true)} required autoComplete="tel" placeholder="(00) 00000-0000" minLength={14} maxLength={15} aria-invalid={ariaInvalid("phone")} aria-describedby={describedBy("phone", "phone-hint")} /><FieldCheck id="phone-check" error={checks.phone} ok="Celular válido" /><small id="phone-hint">Usado pela CredMaisPay para os lembretes de cobrança.</small></div>
          <div className="form-field"><label htmlFor="email">E-mail</label><input id="email" name="email" type="email" defaultValue={v("email")} required autoComplete="email" onBlur={(event) => setEmailHint(emailSuggestion(event.currentTarget.value))} />{emailHint && <small className="field-warning">Quis dizer <button type="button" className="table-link" onClick={() => { const input = formRef.current?.elements.namedItem("email"); if (input instanceof HTMLInputElement) input.value = emailHint; setEmailHint(""); markChanged(); }}>{emailHint}</button>?</small>}</div>
          {!company && <>
            <div className="form-field"><label htmlFor="occupation">Profissão</label><input id="occupation" name="occupation" defaultValue={v("occupation")} maxLength={120} autoComplete="organization-title" list="occupation-options" /><datalist id="occupation-options">{OCCUPATIONS.map((item) => <option key={item} value={item} />)}</datalist></div>
            <div className="form-field"><label htmlFor="monthly_income">Renda mensal (R$)</label><input id="monthly_income" name="monthly_income" type="text" placeholder="1.500,00" defaultValue={v("monthly_income")} onChange={(event) => setIncome(event.target.value)} inputMode="decimal" /></div>
          </>}
        </div>
        {!company && <details className="form-field" open={Object.keys(initialValues).some((key) => key.startsWith("exp_"))}>
          <summary>Despesas mensais do cliente (opcional)</summary>
          <p className="status-explainer">O que o cliente declara pagar por mês. A análise usa o maior valor entre o declarado e o que aparece nos extratos de cada categoria, sem somar os dois. Deixe em branco o que não existe.</p>
          <div className="form-grid">
            {EXPENSE_FIELDS.map(([key, label]) => <div className="form-field" key={key}><label htmlFor={`exp_${key}`}>{label} (R$)</label><input id={`exp_${key}`} name={`exp_${key}`} type="text" inputMode="decimal" defaultValue={initialValues[`exp_${key}`] ?? ""} /></div>)}
          </div>
        </details>}
      </section>

      <section className="form-panel">
        <div className="form-panel-heading"><span className="form-step">02</span><div><h2>{company ? "Endereço do representante" : "Endereço"}</h2><p>Informe o endereço atual.</p></div></div>
        <div className="form-grid form-grid-address">
          <div className="form-field"><label htmlFor="postal_code">CEP</label><input id="postal_code" name="postal_code" defaultValue={maskCep(v("postal_code"))} onChange={(event) => {
            masked(maskCep)(event);
            const field = event.currentTarget, cep = field.value.replace(/\D/g, "");
            checkField(field, false);
            if (cep.length !== 8) { setCepLookup(""); return; }
            if (field.dataset.cepLookup !== cep) setCepLookup("loading");
            void fillAddressFromCep(field, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }).then((found) => {
              // A newer CEP typed meanwhile owns the hint.
              if (found !== null && field.value.replace(/\D/g, "") === cep) setCepLookup(found ? "found" : "missing");
              refreshForm(); saveDraft();
            });
          }} onBlur={(event) => checkField(event.currentTarget, true)} required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" minLength={9} maxLength={9} aria-invalid={ariaInvalid("postal_code")} aria-describedby={describedBy("postal_code")} aria-busy={cepLookup === "loading" || undefined} />
            {cepLookup === "loading" && !checks.postal_code
              ? <small id="postal_code-check" className="field-check" aria-live="polite"><LoaderCircle size={13} className="spin" aria-hidden /> Buscando o endereço…</small>
              : <FieldCheck id="postal_code-check" error={checks.postal_code ?? (cepLookup ? "" : undefined)} ok={cepLookup === "found" ? "CEP encontrado. Confira o endereço." : "CEP válido"} hint={cepLookup === "missing" ? "Não achamos este CEP na consulta. Preencha o endereço." : undefined} />}</div>
          <div className="form-field"><label htmlFor="address_line">Rua ou avenida</label><input id="address_line" name="address_line" defaultValue={v("address_line")} required maxLength={180} autoComplete="address-line1" /></div>
          <div className="form-field"><label htmlFor="address_number">Número</label><input id="address_number" name="address_number" defaultValue={v("address_number")} required maxLength={30} /></div>
          <div className="form-field"><label htmlFor="address_complement">Complemento</label><input id="address_complement" name="address_complement" defaultValue={v("address_complement")} maxLength={100} autoComplete="address-line2" /></div>
          <div className="form-field"><label htmlFor="neighborhood">Bairro</label><input id="neighborhood" name="neighborhood" defaultValue={v("neighborhood")} required maxLength={100} /></div>
          <div className="form-field"><label htmlFor="city">Cidade</label><input id="city" name="city" defaultValue={v("city")} required maxLength={100} autoComplete="address-level2" /></div>
          <div className="form-field"><label htmlFor="state">UF</label><select id="state" name="state" defaultValue={v("state")} required autoComplete="address-level1"><option value="">UF</option>{UFS.map((uf) => <option key={uf}>{uf}</option>)}</select></div>
        </div>
      </section>
      <div className="application-stage-actions"><button type="button" className="button-primary" onClick={() => continueStep(0)}>Continuar para proposta <ArrowRight size={16} /></button></div>
      </details>

      <details id="application-step-1" data-form-step="1" open={activeStep === 1} className="application-stage">
      <summary onClick={(event) => { event.preventDefault(); openStep(1); }}><span>2. Proposta</span><small>{completedSteps[1] ? `${count} parcelas · ${PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · editar` : "Valores e condições da compra"}</small></summary>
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
              if (!priceLocked) setSaleAmount((product.price_cents / 100).toFixed(2));
              setEntryAmount((product.entry_cents / 100).toFixed(2)); setHasEntry(product.entry_cents > 0);
              setInstallmentCount(allowedInstallmentCount(product.installment_count, maxInstallments));
              setPaymentFrequency(product.payment_frequency);
            }}><option value="">Escolha para preencher a proposta</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {(product.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}</option>)}</select></div>}
            {productVariants.length > 0 && <div className="form-field form-field-wide"><label htmlFor="saved_variant">Variação (tamanho, cor...)</label><select id="saved_variant" name="variant_id" value={variantId} onChange={(event) => {
              setVariantId(event.target.value);
              const variant = productVariants.find((item) => item.id === event.target.value);
              const product = products.find((item) => item.id === productId);
              if (product && !priceLocked) setSaleAmount(((variant?.price_cents ?? product.price_cents) / 100).toFixed(2));
              const description = formRef.current?.elements.namedItem("sale_description");
              if (product && description instanceof HTMLInputElement) description.value = variant ? `${product.name} · ${variant.label}` : product.name;
            }}><option value="">Sem variação</option>{productVariants.map((variant) => <option key={variant.id} value={variant.id}>{variant.label}{variant.price_cents ? ` · ${(variant.price_cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}` : ""}</option>)}</select></div>}
            <div className="form-field"><label htmlFor="sale_description">Produto ou composição da venda</label><input id="sale_description" name="sale_description" defaultValue={v("sale_description")} maxLength={240} placeholder={saleExample}
              aria-describedby={storeSegment === "otica" || storeSegment === "pneus" ? "sale_description-hint" : undefined} />
              {storeSegment === "otica" && <small id="sale_description-hint">Descreva a armação, o tipo de lente e os tratamentos vendidos. Mantenha a receita, o grau e as medidas do cliente fora da proposta.</small>}
              {storeSegment === "pneus" && <small id="sale_description-hint">Informe quantidade, medida, índice de carga e velocidade e os serviços incluídos. A compra empresarial fica vinculada ao CNPJ da compradora.</small>}
            </div>
            <div className="form-field"><label htmlFor="proposed_sale_amount">Preço à vista do produto (R$)</label><input id="proposed_sale_amount" name="proposed_sale_amount" type="text" placeholder="1.500,00" value={saleAmount} onChange={(event) => setSaleAmount(event.target.value)} readOnly={priceLocked} required inputMode="decimal" /></div>
            <div className="form-field"><label htmlFor="entry-none">Entrada</label>
              <div className="chip-row !px-0" role="group" aria-label="Entrada">
                <button id="entry-none" type="button" className="filter-chip" aria-pressed={!hasEntry} onClick={() => { setHasEntry(false); setEntryAmount("0"); }}>Sem entrada</button>
                <button type="button" className="filter-chip" aria-pressed={hasEntry} onClick={() => { setHasEntry(true); if (!(entryAmountCents > 0)) setEntryAmount(""); }}>Com entrada</button>
              </div>
              {hasEntry
                ? <><label htmlFor="proposed_entry" className="mt-2">Valor da entrada (R$)</label><input id="proposed_entry" name="proposed_entry" type="text" value={entryAmount} onChange={(event) => setEntryAmount(event.target.value)} inputMode="decimal" required aria-invalid={entryTooHigh || undefined} /></>
                : <input type="hidden" name="proposed_entry" value="0" />}
              {entryTooHigh && <small className="field-error">A entrada precisa ser menor que o valor da venda.</small>}</div>
            <div className="form-field"><label htmlFor="proposed_installment_count">Quantidade de parcelas</label><select id="proposed_installment_count" name="proposed_installment_count" value={installmentCount} onChange={(event) => setInstallmentCount(event.target.value)} required>{Array.from({ length: maxInstallments }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}x</option>)}</select></div>
            <div className="form-field"><label htmlFor="proposed_payment_frequency">Frequência de pagamento</label><select id="proposed_payment_frequency" name="proposed_payment_frequency" value={paymentFrequency} onChange={(event) => setPaymentFrequency(event.target.value as PaymentFrequency)} required>
              {PAYMENT_FREQUENCIES.map((frequency) => <option key={frequency} value={frequency}>{PAYMENT_FREQUENCY_LABELS[frequency]}</option>)}
            </select></div>
            <div className="form-field"><label htmlFor="proposed_first_due_on">Vencimento da primeira parcela</label><input id="proposed_first_due_on" name="proposed_first_due_on" type="date" defaultValue={v("proposed_first_due_on", addDays(today, 30))} min={today} required /></div>
            {canChooseCommission && <div className="form-field-wide"><label className="waiting-check"><input type="checkbox" name="include_commission" value="yes" checked={includeCommission} onChange={(event) => setIncludeCommission(event.target.checked)} /><span><strong>Incluir a comissão no preço ao cliente</strong><small>As parcelas e os juros passam a usar o preço com a comissão incluída.</small></span></label></div>}
            {priceLocked && <input type="hidden" name="include_commission" value="yes" />}
            {includeCommission && <input type="hidden" name="quoted_commission_bps" value={quotedCommissionBps} />}
          </div>
          <aside className="quote-card" aria-live="polite">
            <small>Estimativa da proposta</small>
            {quote ? <>
              <strong>{formatInstallmentBreakdown(count, quote.totalCents, formatQuoteMoney)}</strong>
              {commission && commission.commissionCents > 0 && <dl>
                {includeCommission && <>
                  <div><dt>Preço à vista</dt><dd>{currency.format(cashPriceCents / 100)}</dd></div>
                  <div><dt>Preço no crediário antes dos juros</dt><dd>{currency.format(saleAmountCents / 100)}</dd></div>
                </>}
                <div><dt>Comissão {includeCommission ? "incluída no preço" : "descontada da loja"}</dt><dd>{currency.format(commission.commissionCents / 100)}</dd></div>
                <div><dt>Antecipação estimada da loja</dt><dd>{currency.format(commission.storeAdvanceCents / 100)}</dd></div>
              </dl>}
              <details><summary className="cursor-pointer disclosure-button">Ver cálculo</summary><dl>
                <div><dt>Saldo parcelado</dt><dd>{currency.format((saleAmountCents - entryAmountCents) / 100)}</dd></div>
                <div><dt>Acréscimo por parcela ({(rateBps / 100).toFixed(2).replace(".", ",")}%)</dt><dd>{currency.format(quote.surchargePerInstallmentCents / 100)}</dd></div>
                <div><dt>Total parcelado</dt><dd>{currency.format(quote.totalCents / 100)}</dd></div>
              </dl></details>
              <div className="quote-compare" aria-label="Comparar parcelamentos">{[...new Set([Math.max(1, count - 3), count, Math.min(maxInstallments, count + 3)])].map((option) => {
                try { const alt = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count: option, rateBps }); return <button key={option} type="button" className={option === count ? "is-active" : ""} aria-pressed={option === count} onClick={() => { setInstallmentCount(String(option)); markChanged(); }}>{formatInstallmentBreakdown(option, alt.totalCents, formatQuoteMoney)}</button>; } catch { return null; }
              })}</div>
              {entryForIncome !== null && <p>{entryForIncome <= entryAmountCents
                ? "A parcela cabe em até 30% da renda informada."
                : entryForIncome < cashPriceCents
                  ? `Entrada sugerida para a parcela caber em 30% da renda: ${currency.format(entryForIncome / 100)} (só uma referência; a análise é do operador).`
                  : "Mesmo com entrada, a parcela passa de 30% da renda informada: considere mais parcelas."}</p>}
              <p>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]}. Taxa padrão; o operador confirma os valores finais. Com a venda concluída, a loja recebe o valor menos a comissão de uma vez, por Pix, em até 24 horas; o cliente paga as parcelas à CredMaisPay.</p>
            </> : <p>{commissionError ?? "Preencha o valor da venda, a entrada e as parcelas para ver a estimativa."}</p>}
          </aside>
        </div>
        <label className="waiting-check"><input name="customer_waiting" type="checkbox" value="yes" defaultChecked={v("customer_waiting", "yes") === "yes"} /><span><strong>Cliente está aguardando na loja</strong><small>O operador verá esta informação para priorizar a análise.</small></span></label>
      </section>
      <div className="application-stage-actions"><button type="button" className="button-secondary" onClick={() => openStep(0)}><ArrowLeft size={16} /> Voltar</button><button type="button" className="button-primary" onClick={() => continueStep(1)}>Continuar para documentos <ArrowRight size={16} /></button></div>
      </details>

      <details id="application-step-2" data-form-step="2" open={activeStep === 2} className="application-stage">
      <summary onClick={(event) => { event.preventDefault(); openStep(2); }}><span>3. Documentos</span><small>{documentsComplete ? "Documentos disponíveis · conferir" : documentItems.some((item) => !item.done) ? `${documentItems.filter((item) => !item.done).length} grupo(s) de documentos pendente(s)` : "Confira os meses dos extratos"}</small></summary>
      <section className="form-panel">
        <p className="form-microcopy !mt-0 !mb-3">{resubmission ? "Anexe só o que o operador pediu. O que não for trocado continua valendo." : "PDF, JPG ou PNG. Identidade até 15 MiB; demais arquivos até 20 MB."}</p>
        {!resubmission && company && <p className="form-microcopy">Use o RG ou a CNH do representante, os documentos financeiros da empresa e o comprovante dos poderes de representação.</p>}
        {!resubmission && storeSegment === "otica" && <p className="form-microcopy">Envie os documentos da análise de crédito. Receita e imagens clínicas ficam fora desta ficha.</p>}
        {existingDocuments && existingDocuments.length > 0 && <div className="info-banner"><strong>Já enviados:</strong> {existingDocuments.map((document) => document.detail ? `${document.label} (${document.detail})` : document.label).join(" · ")}. Para trocar os extratos, envie os três meses.</div>}
        {resubmission && requestReason && <div className="info-banner" role="status"><strong>Motivo do pedido da análise</strong><p className="whitespace-pre-wrap break-words">{requestReason}</p></div>}
        {resubmission && requestedDocuments.length > 0 && <div className="form-error">A análise pediu: {requestedDocuments.map((group) => ({ identity: "documento de identidade", address: "comprovante de endereço", bank_statement: "extratos de três meses", income: company ? COMPANY_REPRESENTATION.label.toLowerCase() : "comprovante de renda", other: "outro documento (veja o motivo)" } as Record<string, string>)[group] ?? group).join(", ")}. Os campos pedidos estão destacados.</div>}
        {showDoc("bank_statement") && <div className="form-field">
          <label htmlFor="statement-layout">Como estão os extratos dos três meses?</label>
          <select id="statement-layout" value={statementLayout} onChange={(event) => setStatementLayout(event.currentTarget.value as keyof typeof STATEMENT_LAYOUTS)}>
            <option value="separate">Três arquivos, um por mês</option>
            <option value="combined">Um PDF com os três meses</option>
            <option value="recent">Dois arquivos, com os meses mais recentes no mesmo PDF</option>
            <option value="older">Dois arquivos, com os meses mais antigos no mesmo PDF</option>
          </select>
        </div>}
        <PhoneUploadPanel key={buyerType} onFiles={onPhoneFiles} onModeChange={setUploadMode} slots={phoneSlots} pdfSlots={pdfSlots} company={company} />
        <DocumentChecklist items={documentItems} />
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
            const months = group?.map((month) => monthLabel(formValues[`bank_month_${month}`] || monthBefore(today, month))).join(", ");
            return <FileField key={slot} name={slot} label={`${company ? "Extrato da empresa" : "Extrato bancário"} · ${months ?? ""}`} hidden={!group} pdfOnly={Boolean(group && group.length > 1)} required={Boolean(group && uploadMode === "here" && (!resubmission || requested("bank_statement")) && !phoneFiles[slot])} phone={Boolean(phoneFiles[slot])} highlight={requested("bank_statement")} onPick={onPick} sending={sendState} />;
          })}
          {!company && (showDoc("income") || showDoc("other")) && <FileField name="payslip" label="Holerite" hint="Holerite ou outro comprovante: envie pelo menos um." phone={Boolean(phoneFiles.payslip)} highlight={requested("income")} onPick={onPick} sending={sendState} />}
          {(showDoc("income") || showDoc("other")) && <FileField name="other_income" label={company ? COMPANY_REPRESENTATION.label : "Outro comprovante de renda"} hint={company ? "Ex.: contrato social ou procuração com os poderes do representante." : "Ex.: extrato de benefício ou declaração."} phone={Boolean(phoneFiles.other_income)} highlight={requested("income") || requested("other")} onPick={onPick} sending={sendState} />}
        </div></details>
      </section>
      <div className="application-stage-actions"><button type="button" className="button-secondary" onClick={() => openStep(1)}><ArrowLeft size={16} /> Voltar</button><button type="button" className="button-primary" onClick={() => reviewReady ? openStep(3) : formRef.current?.requestSubmit()}>Revisar solicitação <ArrowRight size={16} /></button></div>
      </details>

      <details id="application-step-3" data-form-step="3" open={activeStep === 3} className="application-stage">
        <summary onClick={(event) => { event.preventDefault(); if (reviewReady) openStep(3); else formRef.current?.requestSubmit(); }}><span>4. Revisão</span><small>{reviewReady ? "Confira os dados antes de enviar" : "Disponível após conferir as etapas anteriores"}</small></summary>
        <section className="application-review form-panel lv-receipt">
          <div className="lv-receipt-head"><ReceiptText size={20} aria-hidden /><h2>Confira com o cliente</h2><p>Esta é a proposta enviada à análise. A CredMaisPay confirma as condições finais.</p></div>
          <div className="application-review-heading"><h3>{company ? "Empresa e representante" : "Cliente"}</h3><button type="button" className="button-secondary" onClick={() => openStep(0)}>{company ? "Conferir dados" : "Editar cliente"}</button></div>
          {company && <dl><div><dt>Empresa e CNPJ</dt><dd>{formValues.buyer_legal_name} · {formValues.buyer_cnpj}</dd></div><div><dt>Endereço da empresa</dt><dd>{formValues.buyer_address}</dd></div></dl>}
          <dl><div><dt>{company ? "Nome e CPF do representante" : "Nome e CPF"}</dt><dd>{formValues.full_name} · {formValues.cpf}</dd></div><div><dt>Nascimento</dt><dd>{formValues.birth_date ? new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${formValues.birth_date}T12:00:00Z`)) : "—"}</dd></div><div><dt>Contato</dt><dd>{formValues.phone} · {formValues.email}</dd></div><div><dt>Endereço</dt><dd>{[formValues.address_line, formValues.address_number, formValues.address_complement, formValues.neighborhood, formValues.city, formValues.state, formValues.postal_code].filter(Boolean).join(", ")}</dd></div>{!company && <div><dt>Profissão / renda mensal</dt><dd>{formValues.occupation || "Não informada"} · {formValues.monthly_income ? currency.format(parseMoneyCents(formValues.monthly_income) / 100) : "Renda não informada"}</dd></div>}</dl>
          <div className="application-review-heading"><h3>Proposta</h3><button type="button" className="button-secondary" onClick={() => openStep(1)}>Editar proposta</button></div>
          <dl><div><dt>Produto</dt><dd>{formValues.sale_description || "Não informado"}</dd></div><div><dt>Venda / entrada</dt><dd>{currency.format(saleAmountCents / 100)} / {entryAmountCents > 0 ? currency.format(entryAmountCents / 100) : "sem entrada"}</dd></div><div><dt>Parcelamento estimado</dt><dd>{quote ? formatInstallmentBreakdown(count, quote.totalCents, formatQuoteMoney) : "—"} · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]}</dd></div><div><dt>Primeiro vencimento</dt><dd>{formValues.proposed_first_due_on ? new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(new Date(`${formValues.proposed_first_due_on}T12:00:00Z`)) : "—"}</dd></div><div><dt>Total das parcelas</dt><dd>{quote ? currency.format(quote.totalCents / 100) : "—"}</dd></div></dl>
          <p className="lv-receipt-total"><span>Parcela estimada</span><strong>{quote ? formatInstallmentBreakdown(count, quote.totalCents, formatQuoteMoney) : "—"}</strong></p>
          <div className="application-review-heading"><h3>Documentos</h3><button type="button" className="button-secondary" onClick={() => openStep(2)}>Conferir documentos</button></div>
          <DocumentChecklist items={documentItems} />
          <label className="consent-check"><input name="consent" type="checkbox" value="yes" required={reviewReady} /><span>O cliente apresentou documento original com foto e autorizou o envio dos dados e documentos à CredMaisPay para análise, contrato e cobrança desta compra, e o contato por WhatsApp, SMS, e-mail e telefone (<a href="/privacidade" target="_blank" rel="noreferrer" className="underline">Política de privacidade</a>).</span></label>
        </section>
      </details>
    </fieldset>
    {message && <div className="form-error" role="alert" ref={errorRef} tabIndex={-1}>{message}</div>}
    <div className="form-submit-row">
      {busy
        ? <button type="button" className="button-secondary" disabled><ArrowLeft size={16} /> Sair</button>
        : <Link href={cancelHref} className="button-secondary"><ArrowLeft size={16} /> Sair</Link>}
      <div className="submit-action">
        {progress && <span className="upload-progress" role="status"><LoaderCircle size={14} className="spin" />{progress}</span>}
        {/* One primary action on screen: each step has its own "Continuar"; sending appears on the review step. */}
        {(busy || activeStep === 3) && <button className={busy || reviewReady ? "button-primary" : "button-secondary"} type="submit" disabled={busy}>{busy ? "Enviando…" : reviewReady && activeStep === 3 ? "Confirmar e enviar para análise" : "Revisar antes de enviar"}<ArrowRight size={15} /></button>}
      </div>
    </div>
    <p className="privacy-note"><ShieldCheck size={14} /> Os documentos ficam em armazenamento privado e só podem ser acessados pela loja responsável e pela equipe autorizada.</p>
    </div>
    <aside className="lv-wizard-side" aria-label="Resumo e o que você vai precisar">
      <section className="ob-card ob-dark">
        <div className="ob-head"><h2>Resumo ao vivo</h2><span className="ob-label">{completedCount} de 4</span></div>
        <span className="lv-meter" aria-hidden="true"><i style={{ width: `${completedCount * 25}%` }} /></span>
        <dl className="lv-wizard-sum">
          <div><dt>Cliente</dt><dd>{formValues.full_name || "A preencher"}{formValues.cpf ? <small>{formValues.cpf}</small> : null}</dd></div>
          <div><dt>Venda</dt><dd>{saleAmountCents > 0 ? currency.format(saleAmountCents / 100) : "—"}<small>{entryAmountCents > 0 ? `Entrada de ${currency.format(entryAmountCents / 100)}` : "Sem entrada"}</small></dd></div>
          <div><dt>Parcelas estimadas</dt><dd>{quote ? formatInstallmentBreakdown(count, quote.totalCents, formatQuoteMoney) : "—"}<small>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]}</small></dd></div>
          <div><dt>Documentos</dt><dd>{documentItems.filter((item) => item.done).length} de {documentItems.length} grupos<small>{documentsComplete ? "Prontos para revisar" : "Anexe aqui ou pelo celular"}</small></dd></div>
        </dl>
      </section>
      <section className="ob-card">
        <h2>O que você vai precisar</h2>
        <ul className="lv-need">
          <li><CheckCircle2 size={15} aria-hidden /> Cliente presente com documento original com foto</li>
          <li><CheckCircle2 size={15} aria-hidden /> RG ou CNH e comprovante de endereço</li>
          <li><CheckCircle2 size={15} aria-hidden /> Extratos de {[1, 2, 3].map((number) => monthLabel(monthBefore(today, number)).split(" ")[0]).join(", ")}</li>
          <li><CheckCircle2 size={15} aria-hidden /> Holerite ou outro comprovante de renda</li>
          <li><CheckCircle2 size={15} aria-hidden /> Celular com DDD e e-mail do cliente</li>
        </ul>
        <p className="ob-quiet">Fotos nítidas, sem reflexo e com as quatro bordas aparecendo evitam pedido de documento. Pelo QR, o cliente fotografa tudo no celular dele.</p>
        <Link className="ob-btn lv-wizard-guide" href="/loja/tutorial/nova-solicitacao" target="_blank" rel="noreferrer"><FileText size={16} aria-hidden /> Guia passo a passo <span className="screen-reader-only">(abre em nova aba)</span></Link>
      </section>
    </aside>
    </div>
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

/** Inline result of a field check (always rendered, so aria-describedby points to it): nothing before the first blur. */
function FieldCheck({ id, error, ok, hint }: { id: string; error?: string; ok: string; hint?: string }) {
  return <small id={id} className={`field-check${error ? " field-error" : hint ? " field-warning" : error === "" ? " is-ok" : ""}`} aria-live="polite">
    {error === undefined ? null : error ? <><AlertCircle size={13} aria-hidden /> {error}</> : hint ? hint : <><CheckCircle2 size={13} aria-hidden /> {ok}</>}
  </small>;
}

/** "outubro de 2026" for a YYYY-MM month (UTC, so server and browser render the same text). */
const monthLabel = (month: string) => new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

type SendState = "fila" | "enviando" | "enviado";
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
