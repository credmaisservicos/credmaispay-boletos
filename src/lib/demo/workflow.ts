import { addPaymentDays, calculateInstallmentTerms, isPaymentFrequency, monthlyDueDate, type PaymentFrequency } from "../billing/payment-terms.ts";

export type DemoApplicationStatus = "submitted" | "in_review" | "approved" | "rejected" | "needs_information" | "sale_completed";

export type DemoApplication = {
  id: string;
  storeId: string;
  status: DemoApplicationStatus;
  proposedSaleAmountCents: number;
  proposedEntryCents: number;
  proposedInstallmentCount: number;
  proposedPaymentFrequency?: PaymentFrequency;
  approvedTerms?: {
    saleAmountCents: number;
    entryCents: number;
    installmentCount: number;
    paymentFrequency: PaymentFrequency;
    addonRateBps: number;
    totalInstallmentsCents: number;
    installmentCents: number;
    validUntil: string;
  };
  decisionReason?: string;
  firstDueOn?: string;
  installments?: DemoInstallment[];
};

export type DemoInstallment = {
  installmentNumber: number;
  dueOn: string;
  amountCents: number;
  status: "scheduled" | "issued" | "sent" | "paid" | "overdue";
  boletoUrl?: string;
  digitableLine?: string;
};

type ApprovalInput = {
  saleAmountCents?: number;
  entryCents?: number;
  installmentCount?: number;
  addonRateBps: number;
  validUntil: string;
};

function validIsoDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00.000Z`))
    && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;
}

function assertPending(application: DemoApplication) {
  if (application.status !== "submitted" && application.status !== "in_review") {
    throw new Error("Application cannot be decided from its current status.");
  }
}

export function approveDemoApplication(application: DemoApplication, input: ApprovalInput, today = new Date().toISOString().slice(0, 10)): DemoApplication {
  assertPending(application);
  const saleAmountCents = input.saleAmountCents ?? application.proposedSaleAmountCents;
  const entryCents = input.entryCents ?? application.proposedEntryCents;
  const installmentCount = input.installmentCount ?? application.proposedInstallmentCount;
  if (!Number.isInteger(saleAmountCents) || saleAmountCents <= 0 || saleAmountCents > application.proposedSaleAmountCents
    || !Number.isInteger(entryCents) || entryCents < 0 || entryCents >= saleAmountCents
    || !Number.isInteger(installmentCount) || installmentCount < 1 || installmentCount > 48
    || !Number.isInteger(input.addonRateBps) || input.addonRateBps < 0 || input.addonRateBps > 10000
    || !validIsoDate(input.validUntil) || input.validUntil < today) {
    throw new Error("Approved terms are incomplete or invalid.");
  }
  const paymentFrequency = application.proposedPaymentFrequency ?? "monthly";
  const terms = calculateInstallmentTerms({ saleAmountCents, entryCents, count: installmentCount, rateBps: input.addonRateBps });
  return {
    ...application,
    status: "approved",
    decisionReason: undefined,
    approvedTerms: {
      saleAmountCents, entryCents, installmentCount, paymentFrequency, addonRateBps: input.addonRateBps,
      totalInstallmentsCents: terms.totalCents,
      installmentCents: terms.installmentCents,
      validUntil: input.validUntil,
    },
  };
}

export function rejectDemoApplication(application: DemoApplication, action: "rejected" | "needs_information", reason: string): DemoApplication {
  assertPending(application);
  const trimmedReason = reason.trim();
  if (trimmedReason.length < 3 || trimmedReason.length > 500) throw new Error("A decision reason is required.");
  return { ...application, status: action, decisionReason: trimmedReason, approvedTerms: undefined };
}

export function provideDemoInformation(application: DemoApplication): DemoApplication {
  if (application.status !== "needs_information") throw new Error("This application is not waiting for information.");
  return { ...application, status: "submitted", decisionReason: undefined };
}

export function buildDemoInstallments({ totalCents, count, firstDueOn, paymentFrequency = "monthly" }: { totalCents: number; count: number; firstDueOn: string; paymentFrequency?: PaymentFrequency }): DemoInstallment[] {
  if (!Number.isInteger(totalCents) || totalCents <= 0 || !Number.isInteger(count) || count < 1 || count > 48 || !validIsoDate(firstDueOn) || !isPaymentFrequency(paymentFrequency)) {
    throw new Error("Installment schedule is invalid.");
  }
  const regularAmount = Math.floor(totalCents / count);
  const remainder = totalCents % count;
  return Array.from({ length: count }, (_, index) => {
    const dueOn = paymentFrequency === "monthly"
      ? monthlyDueDate(firstDueOn, index)
      : addPaymentDays(new Date(`${firstDueOn}T00:00:00.000Z`), index * (paymentFrequency === "weekly" ? 7 : 15));
    return { installmentNumber: index + 1, dueOn, amountCents: regularAmount + (index < remainder ? 1 : 0), status: "scheduled" };
  });
}

export function completeDemoSale(application: DemoApplication, firstDueOn: string, today = new Date().toISOString().slice(0, 10)): DemoApplication {
  const terms = application.approvedTerms;
  if (application.status !== "approved" || !terms || terms.validUntil < today) throw new Error("Approval is missing or expired.");
  if (!validIsoDate(firstDueOn) || firstDueOn < today) throw new Error("First due date cannot be in the past.");
  return {
    ...application,
    status: "sale_completed",
    firstDueOn,
    installments: buildDemoInstallments({ totalCents: terms.totalInstallmentsCents, count: terms.installmentCount, firstDueOn, paymentFrequency: terms.paymentFrequency }),
  };
}

export function registerDemoBoleto(application: DemoApplication, installmentNumber: number, boletoUrl: string, digitableLine: string): DemoApplication {
  if (application.status !== "sale_completed" || !application.installments) throw new Error("The sale has no installment schedule.");
  let parsedUrl: URL;
  try { parsedUrl = new URL(boletoUrl); } catch { throw new Error("Boleto URL must use HTTPS."); }
  if (parsedUrl.protocol !== "https:" || !Number.isInteger(installmentNumber) || digitableLine.length > 120) {
    throw new Error("Boleto details are invalid.");
  }
  const target = application.installments.find((item) => item.installmentNumber === installmentNumber);
  if (!target || target.status === "paid") throw new Error("Installment cannot be changed.");
  return {
    ...application,
    installments: application.installments.map((item) => item.installmentNumber === installmentNumber
      ? { ...item, status: "issued", boletoUrl: parsedUrl.toString(), digitableLine: digitableLine.trim() || undefined }
      : item),
  };
}

export function markDemoInstallmentPaid(application: DemoApplication, installmentNumber: number): DemoApplication {
  if (application.status !== "sale_completed" || !application.installments) throw new Error("The sale has no installment schedule.");
  const target = application.installments.find((item) => item.installmentNumber === installmentNumber);
  if (target?.status === "paid") return application;
  if (!target || !target.boletoUrl || !["issued", "sent", "overdue"].includes(target.status)) throw new Error("A boleto must be issued before recording payment.");
  return {
    ...application,
    installments: application.installments.map((item) => item.installmentNumber === installmentNumber ? { ...item, status: "paid" } : item),
  };
}
