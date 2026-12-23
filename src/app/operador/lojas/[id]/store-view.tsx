import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { createStoreFeeCharge } from "@/app/actions/fees";
import { CopyButton } from "@/components/copy-button";
import { requireOperator } from "@/lib/operator/context";
import { loadOperatorStore, type OperatorStoreDetailQuery } from "@/lib/operator/load-store";
import {
  canInviteStoreBranch,
  operatorStoreHref,
  operatorStoreRegistrationHref,
  storeDirectoryQuery,
} from "@/lib/operator/store-directory.mjs";
import { FEE_STATUS, feeTitle, formatCents, formatDateTime, formatDay, isFutureInstant } from "@/lib/ui/labels";
import { addDays } from "@/lib/ui/dates";
import { registrationMissing, STORE_SEGMENTS } from "@/lib/store/registration";
import { ErrorNote } from "@/components/ui";
import { phoneDigits, storeAlerts, storeHealthLevel } from "@/lib/store/health";

export const RedeHead = ({
  title,
  description,
  eyebrow,
  actions,
}: {
  title: string;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
}) => (
  <header className="screen-head">
    <div className="titles">
      {eyebrow && <div className="small muted">{eyebrow}</div>}
      <h1>{title}</h1>
      {description && <p className="lede">{description}</p>}
    </div>
    {actions && <div className="head-actions">{actions}</div>}
  </header>
);

export function Data({ label, value }: { label: string; value: string }) {
  return (
    <div className="data-item">
      <small>{label}</small>
      <strong>{value}</strong>
    </div>
  );
}

export async function loadStoreView({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<OperatorStoreDetailQuery>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const context = await requireOperator();
  const { client } = context;
  const data = await loadOperatorStore(context, id, searchParams);
  if (!data) notFound();
  const { data: commissionInPrice, error: commissionInPriceError } = await client.rpc("store_commission_in_price_enabled", {
    p_store_id: id,
  });
  const {
    store,
    query,
    memberships,
    activity,
    fees,
    billing,
    blocked,
    openFee,
    openFeeError,
    payoutAccountError,
    parentStore,
    registration,
    branches,
    branchesError,
    networkAdmin,
    onboarding,
    training,
    terms,
    nps,
    branchRows,
    termAcceptances,
    termProofs,
    controls,
    money,
    moneyError,
    blockHistory,
    monthly,
    ceiling,
    signupInvite,
    signupInviteError,
    risk,
    emails,
    emailError,
    recentSales,
    recentSalesError,
    canAdmin,
    canFinance,
    today,
    tab,
  } = data;
  const missing = registration ? registrationMissing(registration) : [];
  const fmtPhone = (value: string | null) => (!value ? "—" : value.replace(/\D/g, "").replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3"));
  const fmtCnpj = (value: string) => value.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  const branchLinks = (branchRows ?? []) as { user_id: string; email: string; role: string; current_store: string | null }[];
  const BRANCH_MESSAGES: Record<string, string> = {
    ok: "Acesso de filial liberado.",
    removida: "Acesso removido.",
    ativa: "Não dá para remover: é a loja que a pessoa está usando agora.",
    email: "Informe um e-mail válido.",
    user_not_found: "Nenhum usuário com este e-mail.",
    not_store_user: "Este e-mail não é de um usuário de loja.",
    erro: "Só o administrador pode liberar filiais.",
  };
  const soldCents = Number(money?.sold_cents ?? 0);
  const paidOut = Number(money?.paid_out_cents ?? 0),
    toPay = Number(money?.to_pay_cents ?? 0);
  const storeMonths = ((monthly ?? []) as { month: string; sold_cents: number; overdue_cents: number }[]).map((row) => ({
    key: row.month,
    label: new Intl.DateTimeFormat("pt-BR", { month: "short", timeZone: "UTC" })
      .format(new Date(`${row.month.slice(0, 10)}T12:00:00Z`))
      .replace(".", ""),
    sold: Number(row.sold_cents),
    overdue: Number(row.overdue_cents),
  }));
  const unblockActive = Boolean(controls?.unblocked_until && controls.unblocked_until >= today);
  const lastFee = (fees ?? [])[0];
  // Billing starts after the free period (registration date in Brazil time + trial days).
  const billingStart = addDays(
    new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(store.created_at)),
    Number(billing?.trial_days ?? 30),
  );
  const feePixActive = Boolean(openFee?.pix_copy_paste) && isFutureInstant(openFee?.charge_expires_at);

  const emailById = new Map(((emails ?? []) as { user_id: string; email: string }[]).map((row) => [row.user_id, row.email]));
  const userLookupFailed = Boolean(emailError);
  const networkCandidates = (memberships ?? []).filter((item) => item.role === "store_admin" && item.active && emailById.has(item.user_id));
  const canSetNetworkAdmin =
    store.active && !branchesError && (branches ?? []).some((branch) => branch.active) && networkCandidates.length > 0;

  const messages: Record<string, string> = {
    configuracao: "Convites não estão disponíveis no momento. Fale com o suporte técnico.",
    email: "Não foi possível enviar o convite por e-mail. Tente novamente em instantes.",
    "outra-loja": "Este usuário já pertence a outra loja ou é operador.",
    convite: "Não foi possível atribuir o acesso. Confira o e-mail e tente novamente.",
    usuario: "Não foi possível atualizar o acesso desse usuário.",
    loja: "Não foi possível atualizar o status da loja.",
    "motivo-status": "Informe o motivo da suspensão (5 a 300 caracteres).",
    repasse: "Confira a conta de recebimento: informe o WalletId de uma conta Asaas vinculada, ou a chave Pix e o tipo da chave.",
  };
  const errorMessage = query.erro && Object.hasOwn(messages, query.erro) ? messages[query.erro] : undefined;
  const signupInviteState = signupInvite && typeof signupInvite === "object" && !Array.isArray(signupInvite) ? signupInvite.state : null;
  const signupInviteEmail =
    signupInvite && typeof signupInvite === "object" && !Array.isArray(signupInvite) && typeof signupInvite.email === "string"
      ? signupInvite.email
      : null;
  const signupInviteFeedback: Record<string, string> = {
    enviado: "Convite solicitado ao serviço de acesso. O responsável pode conferir a caixa de entrada e o spam.",
    vinculado: "A conta confirmada foi vinculada. O responsável pode entrar com o e-mail do cadastro.",
    active: "O responsável já confirmou o e-mail. Ele pode entrar ou solicitar uma nova senha.",
    conflict: "O e-mail já tem um vínculo diferente ou desativado. Confira os acessos antes de enviar.",
    cooldown: "Já houve uma tentativa recente. Aguarde dois minutos e confira o e-mail antes de reenviar.",
    erro: "O envio ou vínculo não pôde ser confirmado. Confira o cadastro e tente novamente.",
  };
  const portfolio = ceiling?.kind === "configured" ? ceiling : null;
  const customerPage = Math.max(1, Math.min(Number(query.pagina) || 1, 100000));
  const voltar = storeDirectoryQuery(query.voltar);
  const tabHref = (name: string) => operatorStoreHref(store.id, { aba: name === "visao" ? undefined : name, voltar });
  const editHref = operatorStoreRegistrationHref(store.id, voltar);
  const inviteParams = new URLSearchParams({ ver: "links", matriz: id });
  if (voltar !== undefined) inviteParams.set("voltar", voltar);
  const inviteHref = canAdmin && canInviteStoreBranch(store) ? `/operador/lojas/cadastros?${inviteParams}#novo-link` : undefined;
  const parentHref = parentStore ? operatorStoreHref(parentStore.id, { voltar }, "#rede") : undefined;

  const contactPhone = phoneDigits(registration?.responsible_phone ?? registration?.whatsapp ?? registration?.phone);
  const alerts = storeAlerts({
    active: store.active,
    blocked: typeof blocked === "boolean" ? blocked : null,
    hasPayout: Boolean(store.payout_destination),
    missingFields: missing.length,
    openCents: risk?.delinquency?.openCents ?? 0,
    overdueCents: risk?.delinquency?.overdueCents ?? 0,
    sold30Cents: recentSalesError || recentSales ? 1 : 0,
    createdOn: store.created_at.slice(0, 10),
    today,
  });
  const level = storeHealthLevel(alerts);
  const fix: Record<string, [string, string] | null> = {
    inactive: canAdmin ? [`${tabHref("config")}#status`, "Reativar"] : null,
    blocked: [`${tabHref("config")}#mensalidade`, "Ver mensalidade"],
    no_payout: [`${tabHref("config")}#conta`, canAdmin ? "Configurar recebimento" : "Ver conta de recebimento"],
    incomplete: canAdmin ? [editHref, "Completar cadastro"] : null,
    overdue: [`/operador/cobrancas?loja=${store.id}`, "Ver cobranças"],
    overdue_high: [`/operador/cobrancas?loja=${store.id}`, "Ver cobranças"],
    no_sales: [`/operador/suporte?loja=${store.id}#novo`, "Falar com a loja"],
  };
  const statusLabel = !store.active ? "Suspensa" : blocked === true ? "Bloqueada: adesão em atraso" : "Ativa";
  const overdueFee = openFee && openFee.due_on < today && !(blocked === true && openFee.kind === "setup");
  const storeLocation = [
    registration?.segment
      ? registration.segment === "outro"
        ? (registration.segment_other ?? "Outro")
        : (STORE_SEGMENTS[registration.segment] ?? registration.segment)
      : null,
    registration?.city ? [registration.city, registration.state].filter(Boolean).join("/") : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const feeCard = (
    <section className={`osd-card${openFee ? " fc-fee-open" : ""}`} id="mensalidade">
      <h2>Taxa de adesão e mensalidade</h2>
      {(fees ?? []).length === 0 && (
        <p>
          Período grátis até {formatDay(billingStart)}. Nesse dia vencem a taxa de adesão (
          {formatCents(Number(billing?.setup_fee_cents ?? 9990))}) e a primeira mensalidade (
          {formatCents(Number(billing?.monthly_fee_cents ?? 12900))}).
        </p>
      )}
      {openFeeError && <ErrorNote retry>Não foi possível consultar a mensalidade em aberto.</ErrorNote>}
      {(fees ?? []).length > 0 && !openFee && !openFeeError && (
        <p>
          Nada em aberto.
          {lastFee
            ? ` Última cobrança: ${feeTitle(lastFee.kind, lastFee.reference_month)} (${FEE_STATUS[lastFee.status]?.label ?? lastFee.status}).`
            : ""}
        </p>
      )}
      {openFee && (
        <>
          <p>
            {feeTitle(openFee.kind, openFee.reference_month)} · {formatCents(Number(openFee.amount_cents))} · vence em{" "}
            {formatDay(openFee.due_on)}
          </p>
          {feePixActive ? (
            <div className="pix-box">
              <label htmlFor="store-fee-pix">Pix copia e cola (envie à loja)</label>
              <textarea id="store-fee-pix" readOnly value={openFee.pix_copy_paste!} rows={3} />
              <div className="inline-actions">
                <CopyButton value={openFee.pix_copy_paste!} label="Copiar Pix" />
                <small className="text-muted">Válido até {formatDateTime(openFee.charge_expires_at!)}</small>
              </div>
            </div>
          ) : !canFinance ? (
            <p className="osd-muted">Só o financeiro ou um administrador gera o Pix.</p>
          ) : (
            <form action={createStoreFeeCharge}>
              <input type="hidden" name="fee_id" value={openFee.id} />
              <button className="a2-button is-primary w-full" type="submit">
                {openFee.charge_id ? "Gerar novo Pix" : "Gerar Pix da mensalidade"}
              </button>
            </form>
          )}
        </>
      )}
      <a href={`/operador/mensalidades?loja=${store.id}&filtro=todas`} className="table-link mt-2 inline-block action-control">
        Ver todas as mensalidades da loja
      </a>
    </section>
  );
  return {
    params,
    searchParams,
    id,
    context,
    client,
    data,
    commissionInPrice,
    commissionInPriceError,
    store,
    query,
    memberships,
    activity,
    fees,
    billing,
    blocked,
    openFee,
    openFeeError,
    payoutAccountError,
    parentStore,
    registration,
    branches,
    branchesError,
    networkAdmin,
    onboarding,
    training,
    terms,
    nps,
    branchRows,
    termAcceptances,
    termProofs,
    controls,
    money,
    moneyError,
    blockHistory,
    monthly,
    ceiling,
    signupInvite,
    signupInviteError,
    risk,
    emails,
    emailError,
    recentSales,
    recentSalesError,
    canAdmin,
    canFinance,
    today,
    tab,
    missing,
    fmtPhone,
    fmtCnpj,
    branchLinks,
    BRANCH_MESSAGES,
    soldCents,
    paidOut,
    toPay,
    storeMonths,
    unblockActive,
    lastFee,
    billingStart,
    feePixActive,
    emailById,
    userLookupFailed,
    networkCandidates,
    canSetNetworkAdmin,
    messages,
    errorMessage,
    signupInviteState,
    signupInviteEmail,
    signupInviteFeedback,
    portfolio,
    customerPage,
    voltar,
    tabHref,
    editHref,
    inviteParams,
    inviteHref,
    parentHref,
    contactPhone,
    alerts,
    level,
    fix,
    statusLabel,
    overdueFee,
    storeLocation,
    feeCard,
  };
}

export type StoreView = Awaited<ReturnType<typeof loadStoreView>>;
