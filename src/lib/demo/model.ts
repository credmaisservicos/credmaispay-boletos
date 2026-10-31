import type { DemoApplication } from "@/lib/demo/workflow";
import { calculateInstallmentTerms, DEFAULT_PAYMENT_RATES_BPS, type PaymentFrequency } from "@/lib/billing/payment-terms";

export const demoStoreId = "store-optica-central";
export const demoStorageKey = "credmaispay-demo-workflow-v2";

export type DemoRequest = {
  application: DemoApplication;
  customerName: string;
  customerCpf: string;
  customerPhone: string;
  customerEmail: string;
  initials: string;
  storeName: string;
  saleDescription: string;
  firstDueOn: string;
  submittedMinutesAgo: number;
  documents: string[];
};

function makeApplication(id: string, storeId: string, status: DemoApplication["status"], sale: number, entry: number, count: number, paymentFrequency: PaymentFrequency = "monthly", rate?: number): DemoApplication {
  const application: DemoApplication = {
    id,
    storeId,
    status,
    proposedSaleAmountCents: sale,
    proposedEntryCents: entry,
    proposedInstallmentCount: count,
    proposedPaymentFrequency: paymentFrequency,
  };
  if (rate !== undefined) {
    const terms = calculateInstallmentTerms({ saleAmountCents: sale, entryCents: entry, count, rateBps: rate });
    application.approvedTerms = {
      saleAmountCents: sale,
      entryCents: entry,
      installmentCount: count,
      paymentFrequency,
      addonRateBps: rate,
      totalInstallmentsCents: terms.totalCents,
      installmentCents: terms.installmentCents,
      validUntil: "2026-11-07",
    };
  }
  return application;
}

export const demoSeedRequests: DemoRequest[] = [
  {
    application: makeApplication("CP-2841", demoStoreId, "submitted", 185000, 35000, 5, "monthly"),
    customerName: "Cliente demonstração 01", customerCpf: "12345678909", customerPhone: "(11) 9****-**21", customerEmail: "cliente01@example.test", initials: "CD",
    storeName: "Ótica Central", saleDescription: "Óculos de grau e lentes", firstDueOn: "2026-11-10", submittedMinutesAgo: 3,
    documents: ["RG ou CNH", "Comprovante de endereço", "3 extratos bancários", "Holerite", "Comprovante de renda"],
  },
  {
    application: makeApplication("CP-2840", "store-visao-cia", "in_review", 246000, 0, 6, "weekly"),
    customerName: "Cliente demonstração 02", customerCpf: "98765432100", customerPhone: "(21) 9****-**84", customerEmail: "cliente02@example.test", initials: "CD",
    storeName: "Visão & Cia.", saleDescription: "Armação e lentes", firstDueOn: "2026-11-15", submittedMinutesAgo: 7,
    documents: ["RG ou CNH", "Comprovante de endereço", "3 extratos bancários", "Holerite", "Comprovante de renda"],
  },
  {
    application: makeApplication("CP-2839", demoStoreId, "needs_information", 98000, 0, 4, "fortnightly"),
    customerName: "Cliente demonstração 03", customerCpf: "52998224725", customerPhone: "(11) 9****-**05", customerEmail: "cliente03@example.test", initials: "CD",
    storeName: "Ótica Central", saleDescription: "Lentes de contato", firstDueOn: "2026-11-20", submittedMinutesAgo: 12,
    documents: ["RG ou CNH", "Comprovante de endereço", "2 de 3 extratos", "Comprovante de renda"],
  },
  {
    application: makeApplication("CP-2838", "store-otica-horizonte", "submitted", 132000, 12000, 4, "monthly"),
    customerName: "Cliente demonstração 04", customerCpf: "11144477735", customerPhone: "(31) 9****-**17", customerEmail: "cliente04@example.test", initials: "CD",
    storeName: "Ótica Horizonte", saleDescription: "Óculos de grau", firstDueOn: "2026-11-10", submittedMinutesAgo: 18,
    documents: ["RG ou CNH", "Comprovante de endereço", "3 extratos bancários", "Holerite", "Comprovante de renda"],
  },
  {
    application: makeApplication("CP-2837", demoStoreId, "approved", 150000, 20000, 4, "monthly", DEFAULT_PAYMENT_RATES_BPS.monthly),
    customerName: "Cliente demonstração 05", customerCpf: "12345678909", customerPhone: "(11) 9****-**29", customerEmail: "cliente05@example.test", initials: "CD",
    storeName: "Ótica Central", saleDescription: "Óculos e lentes", firstDueOn: "2026-11-10", submittedMinutesAgo: 24,
    documents: ["RG ou CNH", "Comprovante de endereço", "3 extratos bancários", "Holerite", "Comprovante de renda"],
  },
];
