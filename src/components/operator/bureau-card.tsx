import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BadgeCheck, PiggyBank, SearchCheck } from "lucide-react";
import { pullOperatorConsultation } from "@/app/actions/bureau";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { OperatorPullForm } from "@/components/bureau/operator-pull-form";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { selectByIds } from "@/lib/queries/batch";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const NOTICES: Record<string, [string, boolean]> = {
  ok: ["Consulta enviada. O resultado aparece aqui em instantes.", false],
  indisponivel: ["Consulta indisponível no momento.", true],
  limite: ["O birô está ocupado. Tente em instantes.", true],
  provedor: ["O birô não respondeu. Tente de novo.", true],
  itens_invalidos: ["Escolha ao menos um item válido para CPF.", true],
  documento_invalido: ["O CPF do cliente é inválido.", true],
  orcamento_excedido: ["Limite de R$ 10,00 em serviços externos desta proposta atingido (consultas e biometria somadas, inclusive cobranças incertas).", true],
  incerto: ["O birô pode ter recebido a solicitação. Não envie outra consulta até a equipe reconciliar o protocolo.", true],
  falha: ["Não foi possível iniciar a consulta.", true],
};
const DEEP_ITEM = "serasa_premium";
const GOOD_PAYER_MIN = 3;
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Paid installments on time and installments late today, for every purchase of the CPF (all stores). */
async function paymentHistory(client: SupabaseClient, cpf: string) {
  const { data: customers } = await client.from("customers").select("id").eq("cpf", cpf).limit(50);
  const customerIds = (customers ?? []).map((row) => row.id);
  if (!customerIds.length) return { onTime: 0, late: 0 };
  const { data: apps } = await selectByIds<{ id: string }>(client, "applications", "id", customerIds, "customer_id");
  const { data: sales } = await selectByIds<{ id: string }>(client, "sales", "id", apps.map((row) => row.id), "application_id");
  const { data: installments } = await selectByIds<{ status: string; due_on: string; paid_at: string | null }>(client, "installments", "status, due_on, paid_at", sales.map((row) => row.id), "sale_id");
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const paidDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  return {
    onTime: installments.filter((row) => row.status === "paid" && row.paid_at && paidDay(row.paid_at) <= row.due_on).length,
    late: installments.filter((row) => ["issued", "sent", "overdue"].includes(row.status) && row.due_on < today).length,
  };
}

/**
 * Bureau pull in the analysis, paid by CredCompras. Uses the application's customer CPF on the server (never one from
 * the browser). Results stay with the analyst: they are not sent to the AI review. To spend less: a saved result of the
 * same CPF (e.g. paid by the store) is reused for free, good payers start unchecked, and the deeper Serasa report is a
 * separate step only when the cheap one is not enough.
 */
export async function BureauCard({ client, applicationId, canCredit, back, notice }: { client: SupabaseClient; applicationId: string; canCredit: boolean; back: "analise" | "detalhe"; notice?: string }) {
  const requestNonce = randomUUID();
  const deepRequestNonce = randomUUID();
  const [catalog, { data: rowRefs, error: rowRefsError }, { data: application }, { data: settings }, { data: pendingSubmission, error: pendingSubmissionError }] = await Promise.all([
    loadBureauCatalog(client),
    client.from("bureau_consultations").select("id, items, status, provider_cost_cents, created_at, finished_at, provider_id, provider_ref, cached_at, error_code")
      .eq("application_id", applicationId).order("created_at", { ascending: false }).limit(5),
    client.from("applications").select("customer_id").eq("id", applicationId).maybeSingle(),
    client.from("platform_settings").select("bureau_reuse_days").eq("singleton", true).maybeSingle(),
    client.from("bureau_consultations").select("id").eq("application_id", applicationId).eq("status", "processando").is("provider_id", null).limit(1).maybeSingle(),
  ]);
  if (rowRefsError) throw new Error("Não foi possível carregar as consultas do bureau.");
  const results = await Promise.all((rowRefs ?? []).filter((row) => row.status === "concluido").map(async (row) => {
    const { data, error } = await client.rpc("get_bureau_consultation_result", { p_consultation_id: row.id });
    if (error) throw new Error("Não foi possível auditar o acesso ao resultado do bureau.");
    return [row.id, data] as const;
  }));
  const resultById = new Map(results);
  const rows = (rowRefs ?? []).map((row) => ({ ...row, results: resultById.get(row.id) ?? null }));
  const { data: customer } = application?.customer_id ? await client.from("customers").select("cpf").eq("id", application.customer_id).maybeSingle() : { data: null };
  const cpf = String(customer?.cpf ?? "").replace(/\D/g, "");
  const reuseDays = Number(settings?.bureau_reuse_days ?? 0);
  const since = daysAgo(reuseDays);
  const [history, { data: saved }] = await Promise.all([
    cpf ? paymentHistory(client, cpf) : Promise.resolve({ onTime: 0, late: 0 }),
    cpf && reuseDays > 0
      ? client.from("bureau_consultations").select("items, finished_at, source").eq("document", cpf).eq("status", "concluido").is("reused_from", null).gte("finished_at", since).order("finished_at", { ascending: false }).limit(5)
      : Promise.resolve({ data: [] as { items: string[]; finished_at: string; source: string }[] }),
  ]);
  const goodPayer = history.onTime >= GOOD_PAYER_MIN && history.late === 0;
  const savedItems = [...new Set((saved ?? []).flatMap((row) => row.items as string[]))];
  const latestSaved = (saved ?? [])[0];

  const cpfItems = catalog.items.filter((item) => item.documents.includes("cpf"));
  const names = Object.fromEntries(catalog.items.map((item) => [item.code, item.name]));
  const pending = (rows ?? []).filter((row) => row.status === "processando").map((row) => row.id);
  const message = notice ? NOTICES[notice] ?? NOTICES.falha : null;
  const deep = cpfItems.find((item) => item.code === DEEP_ITEM);
  const unresolvedSubmission = Boolean(pendingSubmission || pendingSubmissionError || rows.some((row) => row.status === "processando" && !row.provider_id));
  const canDeepen = canCredit && !unresolvedSubmission && catalog.configured && deep && rows.some((row) => row.status === "concluido")
    && !rows.some((row) => (row.items as string[]).includes(DEEP_ITEM));
  // Good payers start with nothing checked: the internal history already answers.
  const defaults = goodPayer ? [] : catalog.defaultItems;

  return <section className="detail-card insights-card" id="bureau">
    <BureauPoller ids={pending} />
    <div className="form-panel-heading"><span className="form-step"><SearchCheck size={15} /></span><div><h2>Consulta de crédito (bureau)</h2><p>Score, pendências, protestos e Receita do CPF do cliente. Paga pela CredCompras; não vai para a IA.</p></div></div>
    {message && <p className={message[1] ? "form-error" : "info-banner"} role="status">{message[0]}</p>}
    {goodPayer && <p className="info-banner" role="status"><BadgeCheck size={14} className="mr-1 inline" />Bom pagador: {history.onTime} parcela(s) paga(s) em dia no crediário e nada em atraso. A consulta é dispensável; nenhum item vem marcado.</p>}
    {latestSaved && <p className="info-banner" role="status"><PiggyBank size={14} className="mr-1 inline" />Já consultado {latestSaved.source === "store" ? "pela loja" : "na análise"} em {formatDateTime(latestSaved.finished_at)}: {savedItems.map((code) => names[code] ?? code).join(", ")}. Puxar esses itens agora não custa nada (usa o resultado guardado).</p>}
    {!catalog.configured ? <p className="status-explainer">Consulta indisponível.</p>
      : canCredit ? unresolvedSubmission ? <p className="status-explainer">Aguarde a reconciliação da consulta anterior antes de iniciar outra.</p>
        : <OperatorPullForm applicationId={applicationId} back={back} requestNonce={requestNonce} items={cpfItems} defaults={defaults} savedSets={(saved ?? []).map((row) => row.items as string[])} />
      : <p className="status-explainer">A consulta é feita por analistas ou administradores.</p>}
    {unresolvedSubmission && <p className="form-error" role="alert">Uma consulta anterior ainda não tem protocolo confirmado. Não envie outra para evitar custo duplicado; a equipe deve reconciliar o envio na Saúde do sistema.</p>}
    {canDeepen && <form action={pullOperatorConsultation} className="mt-2">
      <input type="hidden" name="application_id" value={applicationId} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="request_nonce" value={deepRequestNonce} />
      <input type="hidden" name="items" value={DEEP_ITEM} />
      <details className="cancel-details"><summary className="disclosure-button">Aprofundar (Serasa) · {(saved ?? []).some((row) => (row.items as string[]).includes(DEEP_ITEM)) ? "grátis" : formatCents(deep!.price_cents)}</summary>
        <div className="boleto-form">
          <p className="form-microcopy !m-0">Use só quando a consulta simples deixou dúvida: traz score Serasa, SPC e pendências (Pefin).</p>
          <label className="cancel-confirm"><input type="checkbox" required /> Confirmo a consulta Serasa para esta análise.</label>
          <button className="button-secondary !min-h-9" type="submit">Puxar Serasa</button>
        </div>
      </details>
    </form>}
    {rows.map((row) => {
      const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
      const reportDate = row.cached_at ?? row.finished_at;
      if (row.status === "concluido") return <details key={row.id} className="capacity-more bureau-report">
        <summary><span className={`status-pill ${tone}`}>{label}</span><span>{formatDateTime(row.created_at)} · {row.items.map((code: string) => names[code] ?? code).join(", ")} · {formatCents(Number(row.provider_cost_cents))}</span><small>{reportDate ? `Laudo de ${formatDateTime(reportDate)}${row.cached_at ? " · reaproveitado" : ""}` : "Ver resultado"}</small></summary>
        {(row.provider_id || row.provider_ref) && <p><a className="table-link action-control" href={`/api/consultas/${row.id}/pdf`}>Baixar PDF do laudo</a></p>}
        <BureauResultView results={row.results} names={names} />
      </details>;
      return <p key={row.id} className="mt-3 text-[12px]"><span className={`status-pill ${tone}`}>{label}</span> {formatDateTime(row.created_at)} · {row.items.map((code: string) => names[code] ?? code).join(", ")} · custo {formatCents(Number(row.provider_cost_cents))}</p>;
    })}
  </section>;
}
