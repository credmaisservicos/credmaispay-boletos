import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Gift, Save } from "lucide-react";
import { saveReferralSettings } from "@/app/actions/referrals";

/** Admin settings of "Indique e ganhe" (on/off and the benefit text shown in the customer app). */
export async function ReferralSettingsSection({ client, status }: { client: SupabaseClient; status?: string }) {
  const { data: settings } = await client.from("platform_settings").select("referral_enabled, referral_benefit_text").eq("singleton", true).maybeSingle();
  return <section className="detail-card" id="indicacao">
    <div className="form-panel-heading"><span className="form-step"><Gift size={15} /></span><div><h2>Indique e ganhe</h2><p>O cliente compartilha no app o link da ficha de uma loja parceira. A indicação vale quando o indicado faz a primeira compra; o benefício é dado fora do sistema e marcado em <Link className="table-link" href="/operador/indicacoes">Indicações</Link>.</p></div></div>
    {status === "salvo" && <div className="info-banner" role="status">Indique e ganhe salvo.</div>}
    {status === "erro" && <div className="form-error" role="alert">Para ligar, escreva o benefício (3 a 160 caracteres).</div>}
    <form action={saveReferralSettings} className="decision-form">
      <label className="cancel-confirm"><input type="checkbox" name="referral_enabled" defaultChecked={Boolean(settings?.referral_enabled)} /> Mostrar Indique e ganhe no app do cliente</label>
      <div className="form-field"><label htmlFor="referral-benefit">Benefício para quem indica</label><input id="referral-benefit" name="referral_benefit_text" maxLength={160} defaultValue={settings?.referral_benefit_text ?? ""} placeholder="Ex.: R$ 20 de desconto na próxima parcela" /></div>
      <div><button className="button-primary" type="submit"><Save size={14} /> Salvar Indique e ganhe</button></div>
    </form>
  </section>;
}
