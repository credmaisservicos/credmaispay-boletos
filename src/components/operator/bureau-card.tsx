import type { SupabaseClient } from "@supabase/supabase-js";
import { SearchCheck } from "lucide-react";
import { BureauPoller } from "@/components/bureau/poller";
import { BureauResultView } from "@/components/bureau/result-view";
import { OperatorPullForm } from "@/components/bureau/operator-pull-form";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { loadBureauCatalog } from "@/lib/bureau/run";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const NOTICES: Record<string, [string, boolean]> = {
  ok: ["Consulta enviada. O resultado aparece aqui em instantes.", false],
  indisponivel: ["Consulta indisponível no momento.", true],
  limite: ["O birô está ocupado. Tente em instantes.", true],
  provedor: ["O birô não respondeu. Tente de novo.", true],
  itens_invalidos: ["Escolha ao menos um item válido para CPF.", true],
  documento_invalido: ["O CPF do cliente é inválido.", true],
  falha: ["Não foi possível iniciar a consulta.", true],
};

/**
 * Bureau pull in the analysis, paid by CredMaisPay. Uses the application's customer CPF on the server (never one from
 * the browser). Results stay with the analyst: they are not sent to the AI review.
 */
export async function BureauCard({ client, applicationId, canCredit, back, notice }: { client: SupabaseClient; applicationId: string; canCredit: boolean; back: "analise" | "detalhe"; notice?: string }) {
  const [catalog, { data: rows }] = await Promise.all([
    loadBureauCatalog(client),
    client.from("bureau_consultations").select("id, items, status, provider_cost_cents, results, created_at, provider_id, provider_ref, cached_at")
      .eq("application_id", applicationId).order("created_at", { ascending: false }).limit(5),
  ]);
  const cpfItems = catalog.items.filter((item) => item.documents.includes("cpf"));
  const names = Object.fromEntries(catalog.items.map((item) => [item.code, item.name]));
  const pending = (rows ?? []).filter((row) => row.status === "processando").map((row) => row.id);
  const message = notice ? NOTICES[notice] ?? NOTICES.falha : null;
  return <section className="detail-card insights-card" id="bureau">
    <BureauPoller ids={pending} />
    <div className="form-panel-heading"><span className="form-step"><SearchCheck size={15} /></span><div><h2>Consulta de crédito (bureau)</h2><p>Score, pendências, protestos e Receita do CPF do cliente. Paga pela CredMaisPay; não vai para a IA.</p></div></div>
    {message && <p className={message[1] ? "form-error" : "info-banner"} role="status">{message[0]}</p>}
    {!catalog.configured ? <p className="status-explainer">Consulta indisponível.</p>
      : canCredit ? <OperatorPullForm applicationId={applicationId} back={back} items={cpfItems} defaults={catalog.defaultItems} />
      : <p className="status-explainer">A consulta é feita por analistas ou administradores.</p>}
    {(rows ?? []).map((row) => {
      const [label, tone] = BUREAU_STATUS[row.status] ?? [row.status, "status-review"];
      return <div key={row.id} className="mt-3 grid gap-2">
        <p className="text-[12px]"><span className={`status-pill ${tone}`}>{label}</span> {formatDateTime(row.created_at)} · {row.items.map((code: string) => names[code] ?? code).join(", ")} · custo {formatCents(Number(row.provider_cost_cents))}
          {row.cached_at && <> · <strong>resultado guardado de {formatDateTime(row.cached_at)}</strong></>}{row.status === "concluido" && (row.provider_id || row.provider_ref) && <> · <a className="table-link" href={`/api/consultas/${row.id}/pdf`}>Baixar PDF</a></>}</p>
        {row.status === "concluido" && <BureauResultView results={row.results} names={names} />}
      </div>;
    })}
  </section>;
}
