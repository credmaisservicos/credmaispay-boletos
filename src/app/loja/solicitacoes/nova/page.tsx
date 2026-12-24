import { createHash } from "node:crypto";
import { usableCustomerEmail } from "@/lib/customer/email";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { selectAllPages } from "@/lib/queries/batch";
import { OtherLateNotice } from "@/components/store/other-late-notice";
import { ApplicationForm } from "@/components/application-form";
import { QueuePauseNotice } from "@/components/store/queue-pause-notice";
import { AnalysisTimeNote } from "@/components/store/analysis-time";
import { PreapprovalBadge, type Preapproval } from "@/components/store/preapproval-badge";
import { StoreCrumb } from "@/components/store/store-crumb";
import type { PhoneFile } from "@/components/phone-upload-panel";
import type { PaymentFrequency } from "@/lib/billing/payment-terms";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { variantLabel } from "@/lib/store/niches";
import { DOCUMENT_LABELS, formatStatementMonths, todayInBrazil } from "@/lib/ui/labels";
import { openDocument, sealDocument, sealQuery } from "@/lib/security/document-ref.mjs";
import { withWantedProduct } from "@/lib/store/wanted-product";
import { buyerCompanyInitialValues } from "@/lib/billing/buyer-company";
import { applicationListHref, applicationListQuery, applicationReturnParam, fichasListHref, fichasListQuery, fichasReturnParam } from "@/lib/store/application-list-return";

const PRODUCT_COLUMNS = "id, name, price_cents, entry_cents, installment_count, payment_frequency, imei_tracked";
const VARIANT_PRODUCT_BATCH_SIZE = 100;
type ProposalVariant = { id: string; label: string; price_cents: number | null };
type AvailablePhoneUnit = { id: string; product_id: string; variant_id: string | null; imei_suffix: string; reserved_by_application: boolean };

export default async function NewApplicationPage({ searchParams }: { searchParams: Promise<{ retomar?: string; refazer?: string; cliente?: string; valor?: string; entrada?: string; parcelas?: string; frequencia?: string; cpf?: string | string[]; ref?: string; ficha?: string; produto?: string; variacao?: string; voltar?: string; voltarFichas?: string }> }) {
  const { client, storeId, storeSegment, user, membership } = await requireStoreCan("propostas_criar");
  const [query, terms] = await Promise.all([searchParams, client.rpc("store_terms_required")]);
  if (terms.data === true && !query.retomar) return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading"><div><StoreCrumb parent="Solicitações" href="/loja/solicitacoes">Solicitação</StoreCrumb><h1>Nova solicitação</h1></div>
      {membership.role === "store_admin" && <div className="ob-acts"><Link href="/loja/contratos" className="ob-btn">Conferir contrato</Link></div>}
    </header>
    <ErrorNote>O responsável da unidade precisa aceitar o contrato vigente para enviar novas solicitações.</ErrorNote>
  </div>;
  const listQuery = applicationListQuery(query.voltar);
  const returnParam = applicationReturnParam(listQuery);
  const { retomar, refazer, cliente, entrada, parcelas, frequencia, ficha, produto, variacao } = query;
  // Old links carried the CPF in the URL: move them to the opaque reference, keeping the other values.
  if (typeof query.cpf === "string" && /^\d{11}$/.test(query.cpf)) {
    const kept = new URLSearchParams(Object.entries(query).flatMap(([key, value]) => key !== "cpf" && key !== "ref" && typeof value === "string" ? [[key, value]] : []));
    kept.set("ref", sealDocument(query.cpf) ?? "");
    redirect(`/loja/solicitacoes/nova?${kept}`);
  }
  const cpf = openDocument(query.ref) ?? undefined;
  const catalogRead = Promise.resolve(client.from("store_products").select(PRODUCT_COLUMNS)
    .eq("store_id", storeId).eq("active", true).order("name").order("id").limit(200));
  const settingsRead = Promise.all([
    client.from("platform_settings").select("default_addon_rate_bps, default_weekly_rate_bps, default_fortnightly_rate_bps, commission_rate_bps").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null }>(),
    client.rpc("my_max_installments"),
    client.rpc("store_commission_in_price_available"),
  ]);
  let initialPhoneFiles: Record<string, PhoneFile> | undefined;
  let fromFicha: string | undefined;
  let initialRequestKey: string | undefined;
  let draftOrigin = "nova";
  let initialValues: Record<string, string> | undefined;
  let savedCommission: { priceCents: number; rateBps: number } | undefined;
  let resumeStatus: string | undefined;
  let requestReason: string | undefined;
  let existingDocuments: { label: string; detail?: string }[] | undefined;
  let requestedDocuments: string[] = [];
  let prefillUnavailable = false;

  if (retomar && /^[0-9a-f-]{36}$/i.test(retomar)) {
    const { data: application, error: applicationError } = await client.from("applications")
      .select("id, request_key, customer_id, status, customer_waiting, proposed_cash_price_cents, proposed_commission_rate_bps, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, product_id, variant_id, phone_unit_id, buyer_company")
      .eq("id", retomar).eq("store_id", storeId).is("discarded_at",null)
      .maybeSingle();
    if (applicationError || !application || !["draft", "needs_information"].includes(application.status)) prefillUnavailable = true;
    if (application && ["draft", "needs_information"].includes(application.status)) {
      if (application.proposed_cash_price_cents != null && application.proposed_commission_rate_bps != null) {
        savedCommission = { priceCents: application.proposed_cash_price_cents, rateBps: application.proposed_commission_rate_bps };
      }
      const [{ data: customer, error: customerError }, { data: lastDecision, error: lastDecisionError }, { data: decision, error: decisionError }, { data: documents, error: documentsError }] = await Promise.all([
        client.from("customers")
          .select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
          .eq("id", application.customer_id).eq("store_id", storeId)
          .maybeSingle(),
        application.status === "needs_information" ? client.from("application_decisions").select("requested_documents").eq("application_id", application.id).order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null }),
        application.status === "needs_information" ? client.from("application_decisions").select("reason").eq("application_id", application.id).eq("action", "needs_information")
          .order("created_at", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null }),
        application.status === "needs_information" ? client.from("application_documents").select("document_type, statement_month, additional_statement_months").eq("application_id", application.id).eq("active", true)
          .order("document_type").order("statement_month") : Promise.resolve({ data: [], error: null }),
      ]);
      if (customerError || !customer || lastDecisionError || decisionError || documentsError) prefillUnavailable = true;
      if (customer) {
        initialRequestKey = application.request_key;
        draftOrigin = `solicitacao:${application.request_key}`;
        resumeStatus = application.status;
        if (application.status === "needs_information") {
          requestedDocuments = (lastDecision?.requested_documents as string[] | undefined) ?? [];
          requestReason = decision?.reason ?? undefined;
          existingDocuments = (documents ?? []).map((document) => ({
            label: application.buyer_company && document.document_type === "other_income" ? "Comprovante de poderes de representação" : DOCUMENT_LABELS[document.document_type] ?? document.document_type,
            detail: formatStatementMonths(document) || undefined,
          }));
        }
        const { data: declaredExpenses } = await client.from("application_declared_expenses").select("category, monthly_cents").eq("application_id", application.id);
        initialValues = {
          ...buyerCompanyInitialValues(application.buyer_company),
          ...Object.fromEntries((declaredExpenses ?? []).map((row) => [`exp_${row.category}`, (Number(row.monthly_cents) / 100).toFixed(2)])),
          full_name: customer.full_name,
          cpf: customer.cpf,
          birth_date: customer.birth_date ?? "",
          phone: customer.phone,
          email: usableCustomerEmail(customer.email) ?? "",
          postal_code: customer.postal_code ?? "",
          address_line: customer.address_line ?? "",
          address_number: customer.address_number ?? "",
          address_complement: customer.address_complement ?? "",
          neighborhood: customer.neighborhood ?? "",
          city: customer.city ?? "",
          state: customer.state ?? "",
          occupation: customer.occupation ?? "",
          monthly_income: customer.monthly_income_cents == null ? "" : (customer.monthly_income_cents / 100).toFixed(2),
          proposed_sale_amount: ((savedCommission?.priceCents ?? application.proposed_sale_amount_cents) / 100).toFixed(2),
          proposed_entry: (application.proposed_entry_cents / 100).toFixed(2),
          proposed_installment_count: String(application.proposed_installment_count),
          proposed_payment_frequency: application.proposed_payment_frequency,
          proposed_first_due_on: application.proposed_first_due_on,
          sale_description: application.sale_description ?? "",
          customer_waiting: application.customer_waiting ? "yes" : "no",
          product_id: application.product_id ?? "",
          variant_id: application.variant_id ?? "",
          phone_unit_id: application.phone_unit_id ?? "",
        };
      }
    }
  }

  // New proposal for an existing customer: prefill only the customer fields (a new request key is created).
  if (!initialValues && cliente && /^[0-9a-f-]{36}$/i.test(cliente)) {
    const { data: customer, error: customerError } = await client.from("customers")
      .select("full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents")
      .eq("id", cliente).eq("store_id", storeId).maybeSingle();
    if (customerError || !customer) prefillUnavailable = true;
    if (customer) {
      draftOrigin = `cliente:${cliente}`;
      initialValues = {
        full_name: customer.full_name, cpf: customer.cpf, birth_date: customer.birth_date ?? "", phone: customer.phone, email: usableCustomerEmail(customer.email) ?? "",
        postal_code: customer.postal_code ?? "", address_line: customer.address_line ?? "", address_number: customer.address_number ?? "",
        address_complement: customer.address_complement ?? "", neighborhood: customer.neighborhood ?? "", city: customer.city ?? "",
        state: customer.state ?? "", occupation: customer.occupation ?? "",
        monthly_income: customer.monthly_income_cents == null ? "" : (customer.monthly_income_cents / 100).toFixed(2),
      };
    }
  }

  // Self-service form sent by the customer: data and photos are used in the new application.
  if (!initialValues && ficha && /^[0-9a-f-]{36}$/i.test(ficha)) {
    const { data: pre, error: preError } = await client.from("pre_applications")
      .select("status, application_id, full_name, cpf, birth_date, phone, email, postal_code, address_line, address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, product, amount_cents, upload_session_id, buyer_company")
      .eq("id", ficha).eq("store_id", storeId).maybeSingle();
    if (preError || !pre) prefillUnavailable = true;
    if (pre) {
      if (pre.application_id) redirect(`/loja/solicitacoes/${pre.application_id}`);
      if (pre.status === "discarded" || pre.status === "converted") prefillUnavailable = true;
      initialRequestKey = ficha;
      draftOrigin = `ficha:${ficha}`;
      fromFicha = pre.full_name;
      initialValues = {
        ...buyerCompanyInitialValues(pre.buyer_company),
        full_name: pre.full_name, cpf: pre.cpf, birth_date: pre.birth_date ?? "", phone: pre.phone, email: pre.email ?? "",
        postal_code: pre.postal_code ?? "", address_line: pre.address_line ?? "", address_number: pre.address_number ?? "",
        address_complement: pre.address_complement ?? "", neighborhood: pre.neighborhood ?? "", city: pre.city ?? "", state: pre.state ?? "",
        occupation: pre.occupation ?? "", monthly_income: pre.monthly_income_cents == null ? "" : (pre.monthly_income_cents / 100).toFixed(2),
        sale_description: pre.product ?? "", ...(pre.amount_cents ? { proposed_sale_amount: (pre.amount_cents / 100).toFixed(2) } : {}),
      };
      if (pre.upload_session_id) {
        const { data: files, error: filesError } = await client.from("upload_session_files").select("slot, object_path, mime_type, file_size_bytes").eq("session_id", pre.upload_session_id).order("created_at");
        if (filesError) prefillUnavailable = true;
        initialPhoneFiles = {};
        for (const file of files ?? []) initialPhoneFiles[file.slot] = { object_path: file.object_path, mime_type: file.mime_type, file_size_bytes: Number(file.file_size_bytes) };
      }
    }
  }

  if ((retomar || cliente || ficha) && !initialValues) prefillUnavailable = true;

  // CPF checked in the quick lookup (no customer in this store yet).
  if (!initialValues && typeof cpf === "string" && /^\d{11}$/.test(cpf)) {
    initialValues = { cpf };
    draftOrigin = `cpf:${createHash("sha256").update(`${storeId}:${user.id}:${cpf}`).digest("hex")}`;
  }

  let valor = query.valor;
  if (!retomar && refazer && cliente && /^[0-9a-f-]{36}$/i.test(refazer)) {
    const { data: source } = await client.from("applications").select("proposed_cash_price_cents, proposed_sale_amount_cents")
      .eq("id", refazer).eq("store_id", storeId).eq("customer_id", cliente).is("discarded_at", null).maybeSingle();
    if (source) valor = ((source.proposed_cash_price_cents ?? source.proposed_sale_amount_cents) / 100).toFixed(2);
    else prefillUnavailable = true;
  }

  // A repeated proposal starts with the original amount and terms from its previous record.
  if (!retomar && valor && /^\d{1,9}(\.\d{1,2})?$/.test(valor)) {
    initialValues = {
      ...(initialValues ?? {}),
      proposed_sale_amount: valor,
      proposed_entry: entrada && /^\d{1,9}(\.\d{1,2})?$/.test(entrada) ? entrada : "0",
      ...(parcelas && /^\d{1,2}$/.test(parcelas) ? { proposed_installment_count: parcelas } : {}),
      ...(frequencia && ["monthly", "weekly", "fortnightly"].includes(frequencia) ? { proposed_payment_frequency: frequencia } : {}),
    };
  }

  // The CPF is ready before the independent catalog/configuration queries finish.
  const individualPrefill = initialValues?.buyer_type !== "company";
  const preapprovalCpf = individualPrefill && !retomar && initialValues?.cpf && /^\d{11}$/.test(initialValues.cpf) ? initialValues.cpf : null;
  const preapprovalRead = Promise.resolve(preapprovalCpf ? client.rpc("store_cpf_preapproval", { p_cpf: preapprovalCpf }) : { data: null });
  const { data: productRows, error: productsError } = await catalogRead;
  // The list stops at 200: a product linked to the form (Vender este, saved proposal) outside it is read on its own.
  const wanted = productsError ? { rows: [], failed: false } : await withWantedProduct(client, storeId, PRODUCT_COLUMNS, productRows ?? [], typeof produto === "string" ? produto : initialValues?.product_id);
  if (wanted.failed) prefillUnavailable = true;
  const listedRows = wanted.rows;
  const variantsRead = Promise.all(Array.from({ length: Math.ceil(listedRows.length / VARIANT_PRODUCT_BATCH_SIZE) }, (_, index) => {
    const start = index * VARIANT_PRODUCT_BATCH_SIZE;
    const ids = listedRows.slice(start, start + VARIANT_PRODUCT_BATCH_SIZE).map((product) => product.id);
    return selectAllPages((from, to) => client.from("product_variants")
      .select("id, product_id, attributes, price_cents").eq("store_id", storeId).eq("active", true)
      .in("product_id", ids).order("created_at").order("id").range(from, to), Infinity);
  }));
  const [variantResults, settingsResults, { data: preapproval }] = await Promise.all([variantsRead, settingsRead, preapprovalRead]);
  const [{ data: settings, error: settingsError }, { data: storeFees, error: feesError }, { data: maxInstallmentsData, error: limitError }, { data: commissionAvailable }] = settingsResults;
  const variantsError = variantResults.some(result => result.error);
  if (produto && (productsError || variantsError)) prefillUnavailable = true;
  const variantsByProduct = new Map<string, ProposalVariant[]>();
  if (!variantsError) {
    for (const { data } of variantResults) {
      for (const variant of data) {
        const variants = variantsByProduct.get(variant.product_id) ?? [];
        variants.push({ id: variant.id, label: variantLabel(variant.attributes ?? {}), price_cents: variant.price_cents === null ? null : Number(variant.price_cents) });
        variantsByProduct.set(variant.product_id, variants);
      }
    }
  }
  const products = (productsError || variantsError ? [] : listedRows).map((row) => ({
    ...row, price_cents: Number(row.price_cents), entry_cents: Number(row.entry_cents), payment_frequency: row.payment_frequency as PaymentFrequency,
    imei_tracked: row.imei_tracked === true,
    variants: variantsByProduct.get(row.id) ?? [],
  }));
  if (initialValues?.product_id || initialValues?.variant_id) {
    const savedProduct = products.find((item) => item.id === initialValues?.product_id);
    if (!savedProduct || (initialValues.variant_id && !savedProduct.variants.some((item) => item.id === initialValues?.variant_id))) prefillUnavailable = true;
  }
  // "Vender este" on the products page: the product (and variant) chosen; the database checks they belong to the store.
  const chosen = !retomar ? products.find((item) => item.id === produto) : undefined;
  if (!retomar && produto && !chosen) prefillUnavailable = true;
  if (chosen) {
    const variant = chosen.variants.find((item) => item.id === variacao);
    if (variacao && !variant) prefillUnavailable = true;
    initialValues = {
      ...(initialValues ?? {}), product_id: chosen.id, variant_id: variant?.id ?? "",
      ...(initialValues?.sale_description ? {} : { sale_description: variant ? `${chosen.name} · ${variant.label}` : chosen.name }),
      ...(variant?.price_cents ? { proposed_sale_amount: (variant.price_cents / 100).toFixed(2) } : {}),
    };
  }
  const trackedProductIds = products.filter((item) => item.imei_tracked).map((item) => item.id);
  let phoneUnits: AvailablePhoneUnit[] = [];
  let phoneUnitsError = false;
  if (storeSegment === "celulares" && trackedProductIds.length) {
    const { data, error } = await client.rpc("available_phone_units" as never, {
      p_product_ids: trackedProductIds, p_application_id: retomar && /^[0-9a-f-]{36}$/i.test(retomar) ? retomar : null,
    } as never);
    if (error) phoneUnitsError = true;
    else phoneUnits = (data ?? []) as AvailablePhoneUnit[];
  }
  if (phoneUnitsError) prefillUnavailable = true;
  if (initialValues?.phone_unit_id && !phoneUnits.some((unit) => unit.id === initialValues?.phone_unit_id)) prefillUnavailable = true;
  // Installment limit of the store segment (ótica 6, others 12); the database enforces it too.
  const maxInstallments = Number(maxInstallmentsData);
  const defaultPaymentRatesBps: Record<PaymentFrequency, number> | null = settings ? {
    monthly: settings.default_addon_rate_bps,
    weekly: settings.default_weekly_rate_bps,
    fortnightly: settings.default_fortnightly_rate_bps,
  } : null;
  const commission = Number(storeFees?.commission_rate_bps ?? settings?.commission_rate_bps);
  const configReady = !settingsError && !feesError && !limitError && defaultPaymentRatesBps && Object.values(defaultPaymentRatesBps).every(rate => Number.isSafeInteger(rate) && rate >= 0 && rate <= 10000)
    && Number.isSafeInteger(commission) && commission >= 0 && commission <= 10000 && Number.isSafeInteger(maxInstallments) && maxInstallments >= 1 && maxInstallments <= 48;
  const complementing = resumeStatus === "needs_information";
  const fromFichasList = ficha && !retomar && !cliente;
  const fichasQuery = fromFichasList ? fichasListQuery(query.voltarFichas, sealQuery) : "";
  const submissionReturnParam = [returnParam, fichasReturnParam(fichasQuery)].filter(Boolean).join("&");
  const back = initialRequestKey && retomar
    ? { label: "Ficha da solicitação", href: `/loja/solicitacoes/${retomar}${returnParam ? `?${returnParam}` : ""}${complementing ? "#pendencia" : ""}` }
    : fromFichasList ? { label: "Fichas online", href: fichasListHref(fichasQuery) }
      : { label: "Solicitações", href: applicationListHref(listQuery) };
  if (prefillUnavailable || !configReady) return <div className="chronicle-page request-flow lv-page">
    <header className="chronicle-page-header request-heading"><div><StoreCrumb parent={back.label} href={back.href}>Solicitação</StoreCrumb><h1>Solicitação indisponível</h1></div>
      {prefillUnavailable && <div className="ob-acts"><Link className="ob-btn" href={returnParam ? `/loja/solicitacoes/nova?${returnParam}` : "/loja/solicitacoes/nova"}>Começar outra solicitação</Link></div>}
    </header>
    <ErrorNote retry>{prefillUnavailable ? "Não foi possível carregar os dados, documentos ou a situação deste cadastro. Tente novamente ou volte à origem para evitar uma solicitação em branco ou duplicada." : "Não foi possível carregar as taxas, a comissão ou o limite de parcelas. Tente novamente antes de preencher a proposta."}</ErrorNote>
  </div>;

  const draftStorageKey = `credmaispay-ficha-rascunho:v2:${storeId}:${user.id}:${draftOrigin}`;
  const heading = complementing ? "Complementar solicitação" : resumeStatus === "draft" ? "Continuar rascunho" : initialValues?.full_name ? `Nova solicitação para ${initialValues.full_name}` : "Nova solicitação";
  return <div className="chronicle-page request-flow lv-page">
      <header className="chronicle-page-header request-heading">
        <div><StoreCrumb parent={back.label} href={back.href}>Solicitação</StoreCrumb><h1 className="break-words">{heading}</h1>
          <p>{complementing ? "Confira o pedido e reenvie a solicitação para análise." : fromFicha ? "Confira os dados e as fotos da ficha online, complete o que faltar e envie para análise." : "Preencha os dados, anexe os documentos e confira a proposta antes de enviar para análise."}</p></div>
      </header>
      <Suspense fallback={null}><QueuePauseNotice client={client} /><AnalysisTimeNote client={client} /></Suspense>
      {complementing && !requestedDocuments?.length && <div className="info-banner" role="status"><strong>Pedido da análise</strong><p>{requestReason ?? "Confira o histórico da solicitação para saber o que corrigir."}</p></div>}
      {!retomar && cliente && /^[0-9a-f-]{36}$/i.test(cliente) && <OtherLateNotice client={client} customerId={cliente} />}
      {preapproval && <div className="info-banner" role="status"><PreapprovalBadge preapproval={preapproval as Preapproval} /> Oferta da CredCompras para este CPF. A proposta passa pela análise normal.</div>}
      {resumeStatus === "draft" && <div className="info-banner">Os dados salvos foram preenchidos. Anexe os documentos para enviar.</div>}
      {(productsError || variantsError) && <ErrorNote retry>O catálogo de produtos não pôde ser carregado. Preencha a descrição e os valores manualmente ou tente novamente.</ErrorNote>}
      {phoneUnitsError && <ErrorNote retry>Não foi possível carregar os aparelhos disponíveis. Atualize a tela antes de enviar a proposta.</ErrorNote>}
      <ApplicationForm key={draftStorageKey} draftStorageKey={draftStorageKey} returnParam={submissionReturnParam} cancelHref={back.href} requestReason={complementing && requestedDocuments?.length ? requestReason ?? undefined : undefined} maxInstallments={maxInstallments} initialRequestKey={initialRequestKey} onlineIntake={Boolean(fromFicha)} initialValues={initialValues} defaultPaymentRatesBps={defaultPaymentRatesBps!} today={todayInBrazil()} commissionRateBps={commission} canIncludeCommission={commissionAvailable === true} savedCommission={savedCommission} existingDocuments={complementing ? existingDocuments ?? [] : undefined} requestedDocuments={requestedDocuments} products={products} phoneUnits={phoneUnits} initialPhoneFiles={initialPhoneFiles} storeSegment={storeSegment} allowCompanyBuyer={storeSegment === "pneus" || initialValues?.buyer_type === "company"} />
    </div>;
}
