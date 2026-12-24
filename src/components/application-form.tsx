"use client";

import { Notice } from "@/components/ui/notice";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CheckCircle2, FileText, LoaderCircle, ShieldCheck } from "lucide-react";
import { createDraftApplication, submitDraftApplication } from "@/app/actions/applications";
import { calculateCommissionChoice } from "@/app/loja/simulador/sale-comparison.mjs";
import {
  calculateInstallmentTerms,
  formatInstallmentBreakdown,
  PAYMENT_FREQUENCY_LABELS,
  PAYMENT_FREQUENCIES,
  type PaymentFrequency,
} from "@/lib/billing/payment-terms";
import { formatCents, formatLocalDateTime } from "@/lib/format";
import { monthBefore } from "@/lib/ui/dates";
import { validCpf } from "@/lib/validation/cpf";
import { validPhone } from "@/lib/ui/cep";
import { parseMoneyCents } from "@/lib/ui/money";
import type { PhoneFile } from "@/components/phone-upload-panel";
import { useConfirmation } from "@/components/confirmation-dialog";
import { parseBuyerCompany } from "@/lib/billing/buyer-company";
import { ApplicationCustomer } from "./application-customer";
import { ApplicationProposal, type ApplicationProduct, type PhoneUnitOption } from "./application-proposal";
import { ApplicationReview } from "./application-review";
import {
  allowedTypes,
  COMPANY_REPRESENTATION,
  maxFileSize,
  maxIdentityFileSize,
  monthLabel,
  STATEMENT_LAYOUTS,
  statementSlot,
  type SendState,
  type StatementLayout,
} from "./application-document-rules";

const LazyApplicationDocuments = dynamic(() => import("./application-documents").then((module) => module.ApplicationDocuments), {
  loading: () => (
    <p className="form-panel" role="status">
      Carregando documentos…
    </p>
  ),
});

type InitialValues = Partial<
  Record<
    | "full_name"
    | "cpf"
    | "birth_date"
    | "phone"
    | "email"
    | "postal_code"
    | "address_line"
    | "address_number"
    | "address_complement"
    | "neighborhood"
    | "city"
    | "state"
    | "occupation"
    | "monthly_income"
    | "buyer_type"
    | "buyer_cnpj"
    | "buyer_legal_name"
    | "buyer_address"
    | "proposed_sale_amount"
    | "proposed_entry"
    | "proposed_installment_count"
    | "proposed_payment_frequency"
    | "proposed_first_due_on"
    | "sale_description"
    | "customer_waiting"
    | "product_id"
    | "variant_id"
    | "phone_unit_id"
    | `exp_${string}`,
    string
  >
>;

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
  onlineIntake?: boolean;
  initialValues?: InitialValues;
  defaultPaymentRatesBps: Record<PaymentFrequency, number>;
  today: string;
  /** CredCompras commission on the product, shown so the store sees what it receives. */
  commissionRateBps?: number;
  canIncludeCommission?: boolean;
  savedCommission?: { priceCents: number; rateBps: number };
  /** Documents the analyst asked for (identity, address, bank_statement, income, other). */
  requestedDocuments?: string[];
  /** Resubmission after a request for information: documents already sent stay unless replaced. */
  existingDocuments?: { label: string; detail?: string }[];
  /** Products and plans saved by the store (fill the proposal in one click). */
  products?: ApplicationProduct[];
  phoneUnits?: PhoneUnitOption[];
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

const bucket = "application-documents";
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
  {
    group: "bank_statement",
    label: "Extratos dos 3 meses",
    slots: ["bank_statement_1", "bank_statement_2", "bank_statement_3"],
    all: true,
  },
  { group: "income", label: "Comprovante de renda", slots: ["payslip", "other_income"], all: false },
];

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

/** Fields kept in the on-device draft: the sale only, no customer data. */
const DRAFT_FIELDS = new Set([
  "product_id",
  "variant_id",
  "phone_unit_id",
  "sale_description",
  "customer_waiting",
  "proposed_sale_amount",
  "include_commission",
  "proposed_entry",
  "proposed_installment_count",
  "proposed_payment_frequency",
  "proposed_first_due_on",
]);
const draftOnly = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([name]) => DRAFT_FIELDS.has(name)));

export function ApplicationForm({
  draftStorageKey,
  returnParam = "",
  cancelHref = "/loja/solicitacoes",
  requestReason,
  maxInstallments = 12,
  initialRequestKey,
  onlineIntake = false,
  initialValues = {},
  defaultPaymentRatesBps,
  today,
  commissionRateBps = 0,
  canIncludeCommission = false,
  savedCommission,
  existingDocuments,
  requestedDocuments = [],
  products = [],
  phoneUnits = [],
  initialPhoneFiles,
  allowCompanyBuyer = false,
  storeSegment,
}: Props) {
  const resubmission = Boolean(existingDocuments);
  const startsWithDocuments = resubmission && requestedDocuments.length > 0;
  const initialBuyerType = initialValues.buyer_type ?? "individual";
  const [buyerType, setBuyerType] = useState(initialBuyerType);
  const company = buyerType === "company";
  const [statementLayout, setStatementLayout] = useState<StatementLayout>("separate");
  const statementGroups = STATEMENT_LAYOUTS[statementLayout];
  const statementKeys = statementGroups.map(([first]) => statementSlot(first));
  const documentGroups = DOCUMENT_GROUPS.map((group) =>
    group.group === "bank_statement"
      ? { ...group, slots: statementKeys }
      : company && group.group === "income"
        ? COMPANY_REPRESENTATION
        : group,
  );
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
  const [activeStep, setActiveStep] = useState(startsWithDocuments ? 2 : 0);
  // Keep the native file inputs mounted after the first visit so FormData can still read them.
  const [documentsVisited, setDocumentsVisited] = useState(startsWithDocuments);
  const pendingReview = useRef(false);
  const [reviewReady, setReviewReady] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const [sectionComplete, setSectionComplete] = useState([false, false]);
  const [draftRestored, setDraftRestored] = useState(false);
  // Photos received from the phone (QR code), by file slot.
  const [phoneFiles, setPhoneFiles] = useState<Record<string, PhoneFile>>(initialPhoneFiles ?? {});
  const phoneFilesSignature = useRef("");
  const prefilledPhoneFiles = buyerType === initialBuyerType ? initialPhoneFiles : undefined;
  // Photos already received with a self-service form stay; new phone photos are added on top.
  const onPhoneFiles = useCallback(
    (files: Record<string, PhoneFile>) => {
      const signature = JSON.stringify(
        Object.entries(files)
          .map(([slot, file]) => [slot, file.object_path])
          .sort(),
      );
      if (signature === phoneFilesSignature.current) return;
      phoneFilesSignature.current = signature;
      setPhoneFiles({ ...(prefilledPhoneFiles ?? {}), ...files });
      setReviewReady(false);
      if (Object.keys(files).length) dirty.current = true;
    },
    [prefilledPhoneFiles],
  );
  const [uploadMode, setUploadMode] = useState<"here" | "phone">("here");
  // Files chosen on this device, by slot, with the photo warning (feeds the document checklist).
  const [picked, setPicked] = useState<Record<string, { has: boolean; warning: string; invalid: boolean; mime?: string }>>({});
  const onPick = useCallback(
    (name: string, has: boolean, warning: string, invalid = false, mime?: string) =>
      setPicked((current) => ({ ...current, [name]: { has, warning, invalid, mime } })),
    [],
  );
  const requested = (group: string) => requestedDocuments.includes(group);
  const showDoc = (group: string) => !startsWithDocuments || requested(group);
  const formRef = useRef<HTMLFormElement>(null);
  const resumeReview = useCallback(() => {
    if (!pendingReview.current) return;
    pendingReview.current = false;
    formRef.current?.requestSubmit();
  }, []);
  const refreshForm = useCallback(() => {
    const form = formRef.current;
    if (!form) return;
    const values: Record<string, string> = {};
    for (const [name, value] of new FormData(form)) if (typeof value === "string") values[name] = value;
    setFormValues(values);
    setSectionComplete(
      [0, 1].map((step) => {
        const fields = form.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
          `[data-form-step="${step}"] input, [data-form-step="${step}"] select`,
        );
        return (
          Array.from(fields).every((field) => field.validity.valid) &&
          (step !== 0 ||
            (validCpf(values.cpf ?? "") && validPhone(values.phone ?? "") && (!values.buyer_type || parseBuyerCompany(values).ok)))
        );
      }),
    );
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(refreshForm);
    return () => {
      cancelAnimationFrame(frame);
      if (changeFrame.current !== null) cancelAnimationFrame(changeFrame.current);
      changeFrame.current = null;
    };
  }, [refreshForm]);

  function openStep(step: number) {
    pendingReview.current = false;
    if (step === 2) setDocumentsVisited(true);
    setActiveStep(step);
    requestAnimationFrame(() => {
      const section = formRef.current?.querySelector<HTMLElement>(`#application-step-${step}`);
      section?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start",
      });
      section?.focus({ preventScroll: true });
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
        const buyer = parseBuyerCompany(
          Object.fromEntries([...companyData].filter((entry): entry is [string, string] => typeof entry[1] === "string")),
        );
        if (!buyer.ok) {
          fail(buyer.message, formRef.current.elements.namedItem(buyer.field) as HTMLElement);
          return;
        }
      }
    }
    const section = formRef.current?.querySelector(`[data-form-step="${step}"]`);
    const invalid = Array.from(section?.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select") ?? []).find(
      (field) => !field.validity.valid,
    );
    if (invalid) {
      fail(invalid.validationMessage, invalid);
      return;
    }
    if (step === 1 && entryTooHigh) {
      fail("A entrada precisa ser menor que o valor da venda.", formRef.current?.elements.namedItem("proposed_entry") as HTMLElement);
      return;
    }
    if (step === 1 && entryMissing) {
      fail("Informe o valor da entrada ou escolha Sem entrada.", formRef.current?.elements.namedItem("proposed_entry") as HTMLElement);
      return;
    }
    if (step === 1 && commissionError) {
      fail(commissionError, formRef.current?.elements.namedItem("proposed_sale_amount") as HTMLElement);
      return;
    }
    refreshForm();
    openStep(step + 1);
  }
  // Warn before leaving the page with data typed and not sent.
  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      const form = formRef.current;
      if (!form || busy) return;
      const typed = Array.from(form.elements).some(
        (element) =>
          element instanceof HTMLInputElement &&
          element.type !== "hidden" &&
          element.type !== "file" &&
          element.value &&
          element.defaultValue !== element.value,
      );
      if (typed) {
        event.preventDefault();
        event.returnValue = "";
      }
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
  const [installmentCount, setInstallmentCount] = useState(
    allowedInstallmentCount(initialValues.proposed_installment_count, maxInstallments),
  );
  // Product sold (stock goes down when the sale is completed); only products of the store are listed.
  const [productId, setProductId] = useState(
    products.some((item) => item.id === initialValues.product_id) ? initialValues.product_id! : "",
  );
  const [variantId, setVariantId] = useState(initialValues.variant_id ?? "");
  const [phoneUnitId, setPhoneUnitId] = useState(initialValues.phone_unit_id ?? "");
  const productVariants = products.find((item) => item.id === productId)?.variants ?? [];
  const [paymentFrequency, setPaymentFrequency] = useState<PaymentFrequency>(
    PAYMENT_FREQUENCIES.find((frequency) => frequency === initialValues.proposed_payment_frequency) ?? "monthly",
  );
  function selectProduct(id: string) {
    setProductId(id);
    setVariantId("");
    setPhoneUnitId("");
    const product = products.find((item) => item.id === id);
    if (!product) return;
    const description = formRef.current?.elements.namedItem("sale_description");
    if (description instanceof HTMLInputElement) description.value = product.name;
    if (!priceLocked) setSaleAmount((product.price_cents / 100).toFixed(2));
    setEntryAmount((product.entry_cents / 100).toFixed(2));
    setHasEntry(product.entry_cents > 0);
    setInstallmentCount(allowedInstallmentCount(product.installment_count, maxInstallments));
    setPaymentFrequency(product.payment_frequency);
  }
  function selectVariant(id: string) {
    setVariantId(id);
    setPhoneUnitId("");
    const variant = productVariants.find((item) => item.id === id);
    const product = products.find((item) => item.id === productId);
    if (product && !priceLocked) setSaleAmount(((variant?.price_cents ?? product.price_cents) / 100).toFixed(2));
    const description = formRef.current?.elements.namedItem("sale_description");
    if (product && description instanceof HTMLInputElement)
      description.value = variant ? `${product.name} · ${variant.label}` : product.name;
  }
  function chooseEntry(selected: boolean) {
    setHasEntry(selected);
    if (!selected) setEntryAmount("0");
    else if (!(entryAmountCents > 0)) setEntryAmount("");
  }

  const cashPriceCents = parseMoneyCents(saleAmount);
  const usesSavedPrice = savedCommission && savedCommission.priceCents === cashPriceCents;
  const quotedCommissionBps = includeCommission && usesSavedPrice ? savedCommission.rateBps : commissionRateBps;
  const commission = calculateCommissionChoice(cashPriceCents, quotedCommissionBps, includeCommission);
  const commissionError =
    includeCommission && (!commission?.commissionCents || (!canIncludeCommission && !usesSavedPrice))
      ? "Não foi possível incluir a comissão neste preço. Confira o valor ou desmarque a opção."
      : null;
  const saleAmountCents = includeCommission ? (commission?.customerPriceCents ?? 0) : cashPriceCents;
  const entryAmountCents = parseMoneyCents(entryAmount || "0");
  const count = Number(installmentCount);
  const rateBps = defaultPaymentRatesBps[paymentFrequency];
  let quote: ReturnType<typeof calculateInstallmentTerms> | null = null;
  try {
    if (!commissionError) quote = calculateInstallmentTerms({ saleAmountCents, entryCents: entryAmountCents, count, rateBps });
  } catch {
    /* Inputs are incomplete while the store fills the form. */
  }
  const entryTooHigh = cashPriceCents > 0 && entryAmountCents >= cashPriceCents;
  const entryMissing = hasEntry && !(entryAmountCents > 0);
  // Informative only: entry that keeps the installment (as a monthly amount) within 30% of the declared income.
  const [income, setIncome] = useState(initialValues.monthly_income ?? "");
  const incomeCents = parseMoneyCents(income || "0");
  const perMonth = { monthly: 1, fortnightly: 26 / 12, weekly: 52 / 12 }[paymentFrequency];
  const maxInstallmentCents = Math.floor((incomeCents * 0.3) / perMonth);
  // installment = ceil((sale - entry + surcharge × n) / n) <= max  <=>  entry >= sale + surcharge × n - max × n
  const entryForIncome =
    !company && quote && incomeCents > 0
      ? Math.max(0, saleAmountCents + quote.surchargePerInstallmentCents * count - maxInstallmentCents * count)
      : null;

  useEffect(() => {
    // Older versions kept the draft key in sessionStorage, which could reuse another customer's draft.
    try {
      sessionStorage.removeItem("credmaispay-draft-key");
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Unidentified legacy drafts stay untouched; their ownership cannot be established.
  const DRAFT_KEY = draftStorageKey;
  // The store computer can be shared: the device draft keeps only the sale, never who the customer is (LGPD).
  // An online intake has an idempotency key before the shop has saved any sale terms.
  const autosave = !initialRequestKey || onlineIntake;
  const [initial] = useState(initialValues);
  useEffect(() => {
    if (!autosave) return;
    // Read after mount (the server has no browser storage), in a callback so rendering stays pure.
    const timer = window.setTimeout(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as { at: number; values: Record<string, string> } | null;
        // Drafts saved by older versions held personal data: keep only the sale fields.
        if (saved && Object.keys(saved.values).some((name) => !DRAFT_FIELDS.has(name))) {
          saved.values = draftOnly(saved.values);
          localStorage.setItem(DRAFT_KEY, JSON.stringify(saved));
        }
        if (saved && !canRestoreDraft(saved.at)) localStorage.removeItem(DRAFT_KEY);
        else if (
          saved &&
          (!initial.full_name || onlineIntake ||
            Object.entries(saved.values).some(
              ([name, value]) => value && name in initial && value !== (initial as Record<string, string | undefined>)[name],
            ))
        )
          setDraftSavedAt(new Date(saved.at).toISOString());
      } catch {
        /* storage blocked */
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autosave, initial, onlineIntake, DRAFT_KEY]);
  // "Rascunho salvo há Xs": the existing on-device draft (there is no partial draft on the server before sending).
  const [localSavedAt, setLocalSavedAt] = useState<number | null>(null);
  const [clock, setClock] = useState(0);
  function saveDraft() {
    if (!autosave || !formRef.current) return;
    const values: Record<string, string> = {};
    for (const element of Array.from(formRef.current.elements)) {
      if (
        !(element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) ||
        !DRAFT_FIELDS.has(element.name) ||
        element.type === "file" ||
        element.type === "hidden"
      )
        continue;
      if (element instanceof HTMLInputElement && element.type === "checkbox") values[element.name] = element.checked ? "1" : "";
      else values[element.name] = element.value;
    }
    const at = Date.now();
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ at, values }));
      setLocalSavedAt(at);
      setClock(at);
    } catch {
      /* storage full or blocked */
    }
  }
  useEffect(() => {
    if (localSavedAt === null) return;
    const timer = window.setInterval(() => setClock(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [localSavedAt]);
  const savedSeconds = localSavedAt === null ? null : Math.max(0, Math.round((clock - localSavedAt) / 1000));
  function markChanged() {
    dirty.current = true;
    setReviewReady(false);
    if (changeFrame.current !== null) return;
    changeFrame.current = requestAnimationFrame(() => {
      changeFrame.current = null;
      refreshForm();
      saveDraft();
    });
  }
  function changeBuyerType(type: string) {
    if (type === buyerType) return;
    if (Object.values(picked).some((file) => file.has) || Object.keys(phoneFiles).length) {
      setMessage("O tipo de comprador mudou. Confira os documentos desta proposta na etapa Documentos.");
    }
    setBuyerType(type);
    setPhoneFiles(type === initialBuyerType ? (initialPhoneFiles ?? {}) : {});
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
        else if (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) {
          element.value = value;
          element.setCustomValidity("");
        }
      }
      if (saved.values.proposed_sale_amount && !priceLocked) setSaleAmount(saved.values.proposed_sale_amount);
      if (saved.values.proposed_entry) {
        setEntryAmount(saved.values.proposed_entry);
        setHasEntry(parseMoneyCents(saved.values.proposed_entry) > 0);
      }
      if (saved.values.proposed_installment_count)
        setInstallmentCount(allowedInstallmentCount(saved.values.proposed_installment_count, maxInstallments));
      setPaymentFrequency(PAYMENT_FREQUENCIES.find((frequency) => frequency === saved.values.proposed_payment_frequency) ?? "monthly");
      if (saved.values.product_id !== undefined)
        setProductId(products.some((item) => item.id === saved.values.product_id) ? saved.values.product_id : "");
      if (saved.values.variant_id !== undefined) setVariantId(saved.values.variant_id);
      const consent = formRef.current.elements.namedItem("consent");
      if (consent instanceof HTMLInputElement) consent.checked = false;
      dirty.current = true;
      setReviewReady(false);
      setDraftRestored(true);
      openStep(1);
      requestAnimationFrame(refreshForm);
    } catch {
      /* ignore */
    }
    setDraftSavedAt(null);
  }
  function discardDraft() {
    ask({
      title: "Descartar rascunho?",
      detail: "A venda salva neste aparelho será apagada.",
      label: "Descartar rascunho",
      onConfirm: () => {
        try {
          localStorage.removeItem(DRAFT_KEY);
        } catch {
          /* ignore */
        }
        setDraftSavedAt(null);
        setLocalSavedAt(null);
      },
    });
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
      try {
        action();
      } finally {
        continuing = false;
      }
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty.current && !leaving.current && !continuing && !document.documentElement.hasAttribute("data-unit-switch-confirmed"))
        event.preventDefault();
    };
    const onClick = (event: MouseEvent) => {
      if (
        !dirty.current ||
        leaving.current ||
        continuing ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const anchor = (event.target as HTMLElement | null)?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download") || anchor.getAttribute("href")?.startsWith("#")) return;
      event.preventDefault();
      event.stopPropagation();
      ask({
        title: "Sair sem enviar?",
        detail: "Os dados preenchidos nesta ficha serão perdidos.",
        label: "Sair da ficha",
        onConfirm: continueWith(() => anchor.click()),
      });
    };
    // Switching unit from the menu is a form (Server Action), not a link: ask before it changes the unit of this tab.
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (
        !dirty.current ||
        leaving.current ||
        continuing ||
        event.defaultPrevented ||
        !(form instanceof HTMLFormElement) ||
        !form.matches("[data-unit-switch]")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      ask({
        title: "Trocar de unidade sem enviar?",
        detail: "Os dados e anexos desta ficha serão perdidos.",
        label: "Trocar de unidade",
        onConfirm: continueWith(() => form.requestSubmit(event.submitter ?? undefined)),
      });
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
        field.scrollIntoView({
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
          block: "center",
        });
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
    const invalid = Array.from(form.elements).find(
      (field) => (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) && !field.validity.valid,
    ) as HTMLInputElement | HTMLSelectElement | undefined;
    if (invalid) {
      fail(invalid.validationMessage, invalid);
      return;
    }
    if (entryTooHigh)
      return fail("A entrada precisa ser menor que o valor da venda.", form.elements.namedItem("proposed_entry") as HTMLElement);
    if (entryMissing)
      return fail("Informe o valor da entrada ou escolha Sem entrada.", form.elements.namedItem("proposed_entry") as HTMLElement);
    if (commissionError) return fail(commissionError, form.elements.namedItem("proposed_sale_amount") as HTMLElement);
    if (!Number.isInteger(count) || count < 1 || count > maxInstallments)
      return fail(`Escolha de 1 a ${maxInstallments} parcelas.`, form.elements.namedItem("proposed_installment_count") as HTMLElement);

    const data = new FormData(form);
    if (data.has("buyer_type")) {
      const buyer = parseBuyerCompany(
        Object.fromEntries([...data].filter((entry): entry is [string, string] => typeof entry[1] === "string")),
      );
      if (!buyer.ok) return fail(buyer.message, form.elements.namedItem(buyer.field) as HTMLElement);
    }
    // Review can be requested by a shortcut before the document fields exist.
    if (
      (!resubmission || documentsVisited || statementKeys.some((slot) => phoneFiles[slot])) &&
      !form.querySelector("[data-application-documents]")
    ) {
      openStep(2);
      pendingReview.current = true;
      return;
    }
    const localFile = (key: string) => data.get(key) instanceof File && (data.get(key) as File).size > 0;
    const hasFile = (key: string) => localFile(key) || Boolean(phoneFiles[key]);
    const sendStatements = !resubmission || statementKeys.some(hasFile);
    const fileFields: { key: string; type: ManifestDocument["document_type"]; month: string | null; additionalMonths?: string[] }[] = [
      ...(!resubmission || hasFile("identity") ? [{ key: "identity", type: "identity" as const, month: null }] : []),
      ...(!resubmission || hasFile("address") ? [{ key: "address", type: "address" as const, month: null }] : []),
      ...(sendStatements
        ? statementGroups.map(([first, ...other]) => ({
            key: statementSlot(first),
            type: "bank_statement" as const,
            month: `${String(data.get(`bank_month_${first}`))}-01`,
            additionalMonths: other.map((month) => `${String(data.get(`bank_month_${month}`))}-01`),
          }))
        : []),
      ...(!company && hasFile("payslip") ? [{ key: "payslip", type: "payslip" as const, month: null }] : []),
      ...(hasFile("other_income") ? [{ key: "other_income", type: "other_income" as const, month: null }] : []),
    ];
    if (sendStatements) {
      const bankMonths = ["bank_month_1", "bank_month_2", "bank_month_3"].map((key) => String(data.get(key)));
      if (new Set(bankMonths).size !== 3)
        return fail("Escolha três meses diferentes para os extratos bancários.", form.elements.namedItem("bank_month_1") as HTMLElement);
      if (resubmission && !statementKeys.every(hasFile))
        return fail(
          "Para trocar os extratos, anexe os três meses.",
          form.elements.namedItem(statementKeys.find((key) => !hasFile(key))!) as HTMLElement,
        );
    }
    if (!resubmission && !hasFile("other_income") && (company || !hasFile("payslip")))
      return fail(
        company ? "Anexe o comprovante de poderes de representação." : "Anexe um holerite ou outro comprovante de renda.",
        form.elements.namedItem(company ? "other_income" : "payslip") as HTMLElement,
      );
    const missingRequested = documentGroups.find(
      (item) =>
        (requested(item.group) || (item.group === "income" && requested("other"))) &&
        !(item.all ? item.slots.every(hasFile) : item.slots.some(hasFile)),
    );
    if (missingRequested)
      return fail(
        `Anexe o documento pedido: ${missingRequested.label}.`,
        form.elements.namedItem(missingRequested.slots.find((slot) => !hasFile(slot)) ?? missingRequested.slots[0]) as HTMLElement,
      );

    const files: ((typeof fileFields)[number] & { file: File | null; phone?: PhoneFile })[] = [];
    for (const slot of fileFields) {
      const item = data.get(slot.key);
      const field = form.elements.namedItem(slot.key) as HTMLElement;
      const phoneFile = phoneFiles[slot.key];
      const mime = item instanceof File && item.size ? item.type : phoneFile?.mime_type;
      if (mime && slot.additionalMonths?.length && mime !== "application/pdf")
        return fail("Use um PDF para anexar mais de um mês no mesmo arquivo.", field);
      if (!(item instanceof File) || item.size === 0) {
        // No file chosen here: use the photo taken on the phone for this slot.
        if (phoneFile) {
          files.push({ ...slot, file: null, phone: phoneFile });
          continue;
        }
        return fail(`Anexe o arquivo: ${FILE_LABELS[slot.key]}.`, field);
      }
      const maxSize = slot.key === "identity" ? maxIdentityFileSize : maxFileSize;
      const sizeLabel = slot.key === "identity" ? "15 MiB" : "20 MB";
      const label = company && slot.key === "other_income" ? COMPANY_REPRESENTATION.label.toLowerCase() : FILE_LABELS[slot.key];
      if (!allowedTypes.includes(item.type) || item.size > maxSize)
        return fail(`O arquivo de ${label} precisa ser PDF, JPG ou PNG com até ${sizeLabel}.`, field);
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
      return fail(
        "Não foi possível falar com o servidor. Confira a internet e toque em enviar de novo: os dados e os arquivos continuam na tela. Se a página for recarregada, só os valores da venda ficam salvos.",
      );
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
          documents.push({
            document_type: entry.type,
            file_name: `documento-celular-${entry.key}.${fileExtension(entry.phone.mime_type)}`,
            mime_type: entry.phone.mime_type as ManifestDocument["mime_type"],
            file_size_bytes: entry.phone.file_size_bytes,
            object_path: entry.phone.object_path,
            statement_month: entry.month,
            additional_statement_months: entry.additionalMonths,
          });
          continue;
        }
        if (!entry.file) continue;
        const { compressImage } = await import("@/lib/ui/image");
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
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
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

  const documentItems = documentGroups
    .filter((item) => showDoc(item.group) || (item.group === "income" && showDoc("other")))
    .map((item) => {
      const attached = item.slots.filter((slot) => Boolean(picked[slot]?.has || phoneFiles[slot])).length;
      const kept = resubmission && attached === 0 && !requested(item.group) && !(item.group === "income" && requested("other"));
      const needsPdf =
        item.group === "bank_statement" &&
        statementGroups.some(([first, ...other]) => {
          const slot = statementSlot(first);
          const mime = picked[slot]?.mime ?? phoneFiles[slot]?.mime_type;
          return other.length > 0 && Boolean(mime) && mime !== "application/pdf";
        });
      return {
        label: item.label,
        done:
          !needsPdf &&
          !item.slots.some((slot) => picked[slot]?.invalid) &&
          (kept || (item.all ? attached === item.slots.length : attached > 0)),
        kept,
        progress: item.all && item.slots.length > 1 ? `${attached}/${item.slots.length}` : "",
        warning: needsPdf
          ? "Use um PDF para anexar mais de um mês no mesmo arquivo."
          : (item.slots.map((slot) => picked[slot]?.warning).find(Boolean) ?? ""),
      };
    });
  const bankMonths = [1, 2, 3].map((number) => formValues[`bank_month_${number}`] ?? monthBefore(today, number));
  const documentsComplete =
    documentItems.every((item) => item.done) &&
    (!showDoc("bank_statement") ||
      (bankMonths.every((month) => Boolean(month) && month <= monthBefore(today, 0)) && new Set(bankMonths).size === 3));
  const completedSteps = [
    sectionComplete[0],
    sectionComplete[1] && Boolean(quote) && !entryTooHigh,
    documentsComplete,
    reviewReady && formValues.consent === "yes",
  ];
  const completedCount = completedSteps.filter(Boolean).length;

  return (
    <form
      ref={formRef}
      noValidate
      className="application-form"
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
          event.preventDefault();
          formRef.current?.requestSubmit();
        }
      }}
      onSubmit={handleSubmit}
      onChange={(event) => {
        if (event.target instanceof HTMLInputElement && event.target.name === "consent") {
          dirty.current = true;
          refreshForm();
          saveDraft();
        } else markChanged();
      }}
    >
      {dialog}
      {draftSavedAt && (
        <Notice>
          Há uma venda não enviada salva neste aparelho, sem os dados do cliente ({formatLocalDateTime(draftSavedAt)}).{" "}
          <button type="button" className="table-link" onClick={restoreDraft}>
            Recuperar
          </button>{" "}
          ·{" "}
          <button type="button" className="table-link" onClick={discardDraft}>
            Descartar
          </button>
        </Notice>
      )}
      {draftRestored && (
        <Notice>
          Ficha recuperada. Confira: {count} parcelas · {PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · venda de{" "}
          {formatCents(saleAmountCents)} · entrada de {formatCents(entryAmountCents)}. O limite desta loja é {maxInstallments} parcelas.
          Anexe novamente os arquivos deste aparelho.
        </Notice>
      )}
      <div className="lv-wizard">
        <div className="lv-wizard-main">
          <fieldset disabled={busy} className="application-fieldset">
            <nav className="application-journey" aria-label="Etapas da solicitação">
              <p>
                {completedCount} de 4 etapas completas <span>Os dados ficam preservados ao mudar de etapa.</span>
                {savedSeconds !== null && (
                  <span className="lv-draft-saved">
                    <CheckCircle2 size={13} aria-hidden /> Venda salva neste aparelho (sem dados pessoais ou anexos){" "}
                    {savedSeconds < 5 ? "agora" : savedSeconds < 60 ? `há ${savedSeconds}s` : `há ${Math.floor(savedSeconds / 60)} min`}
                  </span>
                )}
              </p>
              <progress max={4} value={completedCount} aria-label={`${completedCount} de 4 etapas completas`} />
              <ol>
                {FORM_STEPS.map((label, index) => (
                  <li key={label}>
                    <button
                      type="button"
                      className={completedSteps[index] ? "is-done" : undefined}
                      aria-current={activeStep === index ? "step" : undefined}
                      onClick={() => (index === 3 && !reviewReady ? formRef.current?.requestSubmit() : openStep(index))}
                    >
                      <span>{completedSteps[index] ? <CheckCircle2 size={18} aria-label="Completa" /> : index + 1}</span>
                      {label}
                      <small>{completedSteps[index] ? "Completa" : "Pendente"}</small>
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
            <details
              id="application-step-0"
              data-form-step="0"
              open={activeStep === 0}
              className="application-stage"
              tabIndex={-1}
              aria-label={FORM_STEPS[0]}
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  openStep(0);
                }}
              >
                <span>1. Cliente</span>
                <small>{completedSteps[0] ? "Dados preenchidos · editar" : "Dados pessoais e endereço"}</small>
              </summary>
              <ApplicationCustomer
                initialValues={initialValues}
                today={today}
                buyerType={buyerType}
                allowCompanyBuyer={allowCompanyBuyer}
                resubmission={resubmission}
                onBuyerTypeChange={changeBuyerType}
                onIncomeChange={setIncome}
                onEdit={markChanged}
                onAddressChange={() => {
                  refreshForm();
                  saveDraft();
                }}
              />
              <div className="application-stage-actions">
                <button type="button" className="button-primary" onClick={() => continueStep(0)}>
                  Continuar para proposta <ArrowRight size={16} />
                </button>
              </div>
            </details>

            <details
              id="application-step-1"
              data-form-step="1"
              open={activeStep === 1}
              className="application-stage"
              tabIndex={-1}
              aria-label={FORM_STEPS[1]}
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  openStep(1);
                }}
              >
                <span>2. Proposta</span>
                <small>
                  {completedSteps[1]
                    ? `${count} parcelas · ${PAYMENT_FREQUENCY_LABELS[paymentFrequency]} · editar`
                    : "Valores e condições da compra"}
                </small>
              </summary>
              <ApplicationProposal
                initialValues={initialValues}
                today={today}
                storeSegment={storeSegment}
                products={products}
                phoneUnits={phoneUnits}
                productId={productId}
                productVariants={productVariants}
                variantId={variantId}
                phoneUnitId={phoneUnitId}
                saleAmount={saleAmount}
                priceLocked={priceLocked}
                hasEntry={hasEntry}
                entryAmount={entryAmount}
                entryTooHigh={entryTooHigh}
                installmentCount={installmentCount}
                maxInstallments={maxInstallments}
                paymentFrequency={paymentFrequency}
                canChooseCommission={canChooseCommission}
                includeCommission={includeCommission}
                quotedCommissionBps={quotedCommissionBps}
                estimate={{
                  quote,
                  commission,
                  commissionError,
                  count,
                  rateBps,
                  saleAmountCents,
                  entryAmountCents,
                  cashPriceCents,
                  entryForIncome,
                }}
                onProductChange={selectProduct}
                onVariantChange={selectVariant}
                onPhoneUnitChange={setPhoneUnitId}
                onSaleAmountChange={setSaleAmount}
                onEntryChoice={chooseEntry}
                onEntryChange={setEntryAmount}
                onInstallmentCountChange={setInstallmentCount}
                onChooseInstallmentOption={(option) => {
                  setInstallmentCount(String(option));
                  markChanged();
                }}
                onPaymentFrequencyChange={setPaymentFrequency}
                onCommissionChange={setIncludeCommission}
              />
              <div className="application-stage-actions">
                <button type="button" className="button-secondary" onClick={() => openStep(0)}>
                  <ArrowLeft size={16} /> Voltar
                </button>
                <button type="button" className="button-primary" onClick={() => continueStep(1)}>
                  Continuar para documentos <ArrowRight size={16} />
                </button>
              </div>
            </details>

            <details
              id="application-step-2"
              data-form-step="2"
              open={activeStep === 2}
              className="application-stage"
              tabIndex={-1}
              aria-label={FORM_STEPS[2]}
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  openStep(2);
                }}
              >
                <span>3. Documentos</span>
                <small>
                  {documentsComplete
                    ? "Documentos disponíveis · conferir"
                    : documentItems.some((item) => !item.done)
                      ? `${documentItems.filter((item) => !item.done).length} grupo(s) de documentos pendente(s)`
                      : "Confira os meses dos extratos"}
                </small>
              </summary>
              {documentsVisited && (
                <LazyApplicationDocuments
                  buyerType={buyerType}
                  existingDocuments={existingDocuments}
                  requestedDocuments={requestedDocuments}
                  requestReason={requestReason}
                  storeSegment={storeSegment}
                  today={today}
                  statementLayout={statementLayout}
                  onStatementLayoutChange={setStatementLayout}
                  bankMonths={bankMonths}
                  checklist={<DocumentChecklist items={documentItems} />}
                  phoneFiles={phoneFiles}
                  uploadMode={uploadMode}
                  sendState={sendState}
                  onReady={resumeReview}
                  onPhoneFiles={onPhoneFiles}
                  onUploadModeChange={setUploadMode}
                  onPick={onPick}
                />
              )}
              <div className="application-stage-actions">
                <button type="button" className="button-secondary" onClick={() => openStep(1)}>
                  <ArrowLeft size={16} /> Voltar
                </button>
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => (reviewReady ? openStep(3) : formRef.current?.requestSubmit())}
                >
                  Revisar solicitação <ArrowRight size={16} />
                </button>
              </div>
            </details>

            <details
              id="application-step-3"
              data-form-step="3"
              open={activeStep === 3}
              className="application-stage"
              tabIndex={-1}
              aria-label={FORM_STEPS[3]}
            >
              <summary
                onClick={(event) => {
                  event.preventDefault();
                  if (reviewReady) openStep(3);
                  else formRef.current?.requestSubmit();
                }}
              >
                <span>4. Revisão</span>
                <small>{reviewReady ? "Confira os dados antes de enviar" : "Disponível após conferir as etapas anteriores"}</small>
              </summary>
              <ApplicationReview
                values={formValues}
                buyerType={company ? "company" : "individual"}
                proposal={{ saleAmountCents, entryAmountCents, totalCents: quote?.totalCents ?? null, count, paymentFrequency }}
                consentRequired={reviewReady}
                onEdit={openStep}
              >
                <DocumentChecklist items={documentItems} />
              </ApplicationReview>
            </details>
          </fieldset>
          {message && (
            <div className="form-error" role="alert" ref={errorRef} tabIndex={-1}>
              {message}
            </div>
          )}
          <div className="form-submit-row">
            {busy ? (
              <button type="button" className="button-secondary" disabled>
                <ArrowLeft size={16} /> Sair
              </button>
            ) : (
              <Link href={cancelHref} className="button-secondary">
                <ArrowLeft size={16} /> Sair
              </Link>
            )}
            <div className="submit-action">
              {progress && (
                <span className="upload-progress" role="status">
                  <LoaderCircle size={14} className="spin" />
                  {progress}
                </span>
              )}
              {/* One primary action on screen: each step has its own "Continuar"; sending appears on the review step. */}
              {(busy || activeStep === 3) && (
                <button className={busy || reviewReady ? "button-primary" : "button-secondary"} type="submit" disabled={busy}>
                  {busy ? "Enviando…" : reviewReady && activeStep === 3 ? "Confirmar e enviar para análise" : "Revisar antes de enviar"}
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
          <p className="privacy-note">
            <ShieldCheck size={14} /> Os documentos ficam em armazenamento privado e só podem ser acessados pela loja responsável e pela
            equipe autorizada.
          </p>
        </div>
        <aside className="lv-wizard-side" aria-label="Resumo e o que você vai precisar">
          <section className="ob-card ob-dark">
            <div className="ob-head">
              <h2>Resumo ao vivo</h2>
              <span className="ob-label">{completedCount} de 4</span>
            </div>
            <span className="lv-meter" aria-hidden="true">
              <i style={{ width: `${completedCount * 25}%` }} />
            </span>
            <dl className="lv-wizard-sum">
              <div>
                <dt>Cliente</dt>
                <dd>
                  {formValues.full_name || "A preencher"}
                  {formValues.cpf ? <small>{formValues.cpf}</small> : null}
                </dd>
              </div>
              <div>
                <dt>Venda</dt>
                <dd>
                  {saleAmountCents > 0 ? formatCents(saleAmountCents) : "—"}
                  <small>{entryAmountCents > 0 ? `Entrada de ${formatCents(entryAmountCents)}` : "Sem entrada"}</small>
                </dd>
              </div>
              <div>
                <dt>Parcelas estimadas</dt>
                <dd>
                  {quote ? formatInstallmentBreakdown(count, quote.totalCents, formatCents) : "—"}
                  <small>{PAYMENT_FREQUENCY_LABELS[paymentFrequency]}</small>
                </dd>
              </div>
              <div>
                <dt>Documentos</dt>
                <dd>
                  {documentItems.filter((item) => item.done).length} de {documentItems.length} grupos
                  <small>{documentsComplete ? "Prontos para revisar" : "Anexe aqui ou pelo celular"}</small>
                </dd>
              </div>
            </dl>
          </section>
          <section className="ob-card">
            <h2>O que você vai precisar</h2>
            <ul className="lv-need">
              <li>
                <CheckCircle2 size={15} aria-hidden /> Cliente presente com documento original com foto
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden /> RG ou CNH e comprovante de endereço
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden /> Extratos de{" "}
                {[1, 2, 3].map((number) => monthLabel(monthBefore(today, number)).split(" ")[0]).join(", ")}
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden /> Holerite ou outro comprovante de renda
              </li>
              <li>
                <CheckCircle2 size={15} aria-hidden /> Celular com DDD e e-mail do cliente
              </li>
            </ul>
            <p className="ob-quiet">
              Fotos nítidas, sem reflexo e com as quatro bordas aparecendo evitam pedido de documento. Pelo QR, o cliente fotografa tudo no
              celular dele.
            </p>
            <Link className="ob-btn lv-wizard-guide" href="/loja/tutorial/nova-solicitacao" target="_blank" rel="noreferrer">
              <FileText size={16} aria-hidden /> Guia passo a passo <span className="screen-reader-only">(abre em nova aba)</span>
            </Link>
          </section>
        </aside>
      </div>
    </form>
  );
}

/** Required documents at a glance: done, kept from the last submission, or missing; photo warnings never block. */
function DocumentChecklist({ items }: { items: { label: string; done: boolean; kept: boolean; progress: string; warning: string }[] }) {
  return (
    <ul className="doc-checklist" aria-label="Documentos exigidos">
      {items.map((item) => (
        <li key={item.label} className={item.done ? "is-done" : ""}>
          {item.done ? <CheckCircle2 size={14} aria-hidden /> : <FileText size={14} aria-hidden />}
          <span>
            {item.label}
            {item.progress ? ` · ${item.progress}` : ""}
            <small>{item.kept ? "Já enviado" : item.done ? "Anexado" : "Falta anexar"}</small>
            {item.warning && <small className="field-warning">{item.warning}</small>}
          </span>
        </li>
      ))}
    </ul>
  );
}
