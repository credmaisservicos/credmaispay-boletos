"use client";

import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { CarnetDocument, type CarnetInstallment, type CarnetSale, type CarnetStoreProfile } from "@/components/billing/carnet-document";
import { DemoShell } from "@/components/demo/demo-shell";
import { demoSeedRequests, demoStorageKey, type DemoRequest } from "@/lib/demo/model";
import { buildDemoInstallments } from "@/lib/demo/workflow";

const demoProfile: CarnetStoreProfile = {
  legal_name: "Ótica Central Comércio Ltda.", cnpj: "00.000.000/0000-00", phone: "(11) 3000-0000",
  email: "contato@oticacentral.example", postal_code: "01000-000", address_line: "Rua Exemplo",
  address_number: "123", address_complement: null, neighborhood: "Centro", city: "São Paulo", state: "SP", logo_url: null,
};

export function DemoCarnetView({ requestId }: { requestId: string }) {
  const [request, setRequest] = useState<DemoRequest | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!requestId) {
        const sample = demoSeedRequests.find((row) => row.application.id === "CP-2837");
        if (sample?.application.approvedTerms) {
          setRequest({
            ...sample,
            application: {
              ...sample.application,
              status: "sale_completed",
              installments: buildDemoInstallments({ totalCents: sample.application.approvedTerms.totalInstallmentsCents, count: sample.application.approvedTerms.installmentCount, firstDueOn: "2026-11-10", paymentFrequency: sample.application.approvedTerms.paymentFrequency }),
            },
          });
        }
        setReady(true);
        return;
      }

      try {
        const saved = window.localStorage.getItem(demoStorageKey);
        const rows: unknown = saved ? JSON.parse(saved) : [];
        if (Array.isArray(rows)) {
          const match = rows.find((row) => row?.application?.id === requestId && row.application.status === "sale_completed");
          if (match) setRequest(match as DemoRequest);
        }
      } catch {
        window.localStorage.removeItem(demoStorageKey);
      }
      setReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [requestId]);

  const application = request?.application;
  const terms = application?.approvedTerms;
  const sale: CarnetSale | null = terms ? {
    sale_amount_cents: terms.saleAmountCents,
    entry_cents: terms.entryCents,
    installment_count: terms.installmentCount,
    payment_frequency: terms.paymentFrequency ?? "monthly",
    addon_rate_bps: terms.addonRateBps,
    total_installments_cents: terms.totalInstallmentsCents,
  } : null;
  const installments: CarnetInstallment[] = (application?.installments ?? []).map((item) => ({
    id: `${application?.id}-${item.installmentNumber}`,
    installment_number: item.installmentNumber,
    due_on: item.dueOn,
    amount_cents: item.amountCents,
    status: item.status,
    boleto_url: item.boletoUrl ?? null,
    digitable_line: item.digitableLine ?? null,
  }));

  return <DemoShell title="Carnê digital" view="loja" active="billing">
    <div className="page-content">
      {!ready ? <div className="panel p-6 text-muted">Carregando carnê…</div>
        : request && sale ? <CarnetDocument
          sale={sale}
          customer={{ full_name: request.customerName, protocol: request.application.id, sale_description: request.saleDescription }}
          storeName={request.storeName}
          storeProfile={demoProfile}
          installments={installments}
          backHref={`/demo/cobrancas?id=${encodeURIComponent(request.application.id)}&view=store`}
          demo
        />
        : <section className="panel empty-state"><h1 className="text-lg font-semibold">Carnê não encontrado</h1><p>Conclua a venda ou escolha um carnê das cobranças da demonstração.</p><Link href="/demo/cobrancas?view=store" className="button-secondary mt-3"><ArrowLeft size={14} /> Ver cobranças</Link></section>}
    </div>
  </DemoShell>;
}
