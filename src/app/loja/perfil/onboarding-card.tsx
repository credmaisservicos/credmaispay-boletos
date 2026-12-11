import Link from "next/link";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

const checklistSteps = [
  ["contrato", "Contrato da loja"], ["documentos", "Documentos da loja"],
  ["treinamento", "Treinamento da equipe"], ["material", "Material de divulgação"], ["visita", "Visita à loja"],
] as const;
const checklistSchema = z.object({
  contrato: z.boolean(), documentos: z.boolean(), treinamento: z.boolean(), material: z.boolean(), visita: z.boolean(),
  payout_status: z.enum(["verified", "unverified", "missing"]), payout_required: z.boolean(),
});

export async function StoreOnboardingCard({ client, canReadPayouts }: { client: SupabaseClient; canReadPayouts: boolean }) {
  const { data, error } = await client.rpc("store_onboarding_status");
  const checklist = checklistSchema.safeParse(error ? null : data);
  return <section className="settings-card" id="credenciamento">
    <h2>Credenciamento da unidade</h2>
    <div className="chronicle-header-actions"><Link className="chronicle-button" href="/loja/contratos">Contratos</Link>{canReadPayouts && <Link className="chronicle-button" href="/loja/repasses/conta">Conta de recebimento</Link>}</div>
    {checklist.success ? <>
      <dl className="detail-data-grid">
        {checklistSteps.map(([key, label]) => <div className="data-item" key={key}><dt>{label}</dt>
          <dd><strong>{checklist.data[key] ? "Concluído" : "Pendente"}</strong></dd></div>)}
        <div className="data-item"><dt>Conta de recebimento</dt><dd><strong>{
          checklist.data.payout_status === "verified" ? "Conferida" : checklist.data.payout_status === "missing" ? "Ainda sem conta" : "Conferência pendente"
        }</strong></dd></div>
      </dl>
      {checklist.data.payout_required && <p className="info-banner">Concluir vendas exige uma conta conferida para receber as antecipações.
        {" "}<Link className="row-subtle-link" href="/loja/suporte?novo=1#novo">Fale com a CredMaisPay</Link>.
      </p>}
    </> : <p className="form-error" role="alert">Não foi possível consultar o credenciamento. Atualize a página para tentar de novo.</p>}
  </section>;
}
