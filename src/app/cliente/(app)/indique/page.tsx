import { redirect } from "next/navigation";
import { Gift } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { dayShort, localDay } from "../format";
import { ReferralShare } from "./referral-share";
import { SensitiveText } from "../sensitive-text";
import { BackToAccount } from "../back-to-account";

type Partner = { name: string; city: string | null; slug: string };
type Program = {
  enabled: boolean; benefit?: string | null; code?: string; default_slug?: string | null;
  referrals?: { first_name: string; store: string; status: string; created_at: string }[];
};

const STATUS: Record<string, { label: string; tone: string }> = {
  pendente: { label: "Ficha enviada", tone: "is-info" }, qualificada: { label: "Comprou: benefício a caminho", tone: "is-good" },
  recompensada: { label: "Benefício concedido", tone: "is-good" }, cancelada: { label: "Não valeu", tone: "" },
};

/** "Indique e ganhe": share a partner store's ficha with the customer's code and follow the referrals. */
export default async function CustomerReferralPage({ searchParams }: { searchParams: Promise<{ loja?: string }> }) {
  await requireCustomerOverview();
  const token = await customerToken();
  // Demo mode has no session token: the program is not shown there.
  const [program, stores, { loja }] = await Promise.all([
    token ? customerRpc<Program>("customer_referrals", { p_token: token }) : null,
    customerRpc<Partner[]>("public_partner_stores", {}),
    searchParams,
  ]);
  if (!program?.enabled || !program.code) redirect(token ? "/cliente/mais?indicacao=indisponivel" : "/cliente/mais");
  const partners = stores ?? [];
  const slug = [loja, program.default_slug, partners[0]?.slug].find((item) => item && partners.some((store) => store.slug === item));
  const referrals = program.referrals ?? [];
  // shortcut: counted from the latest 100 referrals the RPC returns; move the counts to the database past that.
  const bought = referrals.filter((item) => item.status === "qualificada" || item.status === "recompensada").length;
  const granted = referrals.filter((item) => item.status === "recompensada").length;

  return <>
    <BackToAccount /><h1 className="capp-title">Indique e ganhe</h1>
    <section className="capp-card">
      <div className="capp-card-head"><h2><Gift size={18} className="inline" /> <SensitiveText>{program.benefit ?? "Indique um amigo"}</SensitiveText></h2></div>
      <p className="capp-muted">Envie o link da ficha de uma loja parceira. Quando seu amigo fizer a primeira compra no crediário, a CredMaisPay entra em contato para dar o benefício.</p>
      {slug ? <ReferralShare stores={partners} defaultSlug={slug} code={program.code} base={process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : ""} />
        : <p className="capp-muted">Nenhuma loja parceira disponível agora.</p>}
      <p className="capp-muted">Seu código: <strong>{program.code}</strong></p>
    </section>
    {referrals.length > 0 && <section className="capp-referral-stats" aria-label="Resultado das indicações">
      <div><strong>{referrals.length}</strong><small>indicaç{referrals.length === 1 ? "ão" : "ões"}</small></div>
      <div><strong>{bought}</strong><small>{bought === 1 ? "amigo comprou" : "amigos compraram"}</small></div>
      <div><strong>{granted}</strong><small>benefício{granted === 1 ? "" : "s"} concedido{granted === 1 ? "" : "s"}</small></div>
    </section>}
    <section id="minhas-indicacoes" className="capp-section capp-finance-anchor">
      <div className="capp-section-head"><h2>Minhas indicações</h2></div>
      {referrals.length === 0 && <div className="capp-empty"><strong>Nenhuma indicação ainda</strong><small>Envie o link acima a um amigo. Quando ele fizer a ficha, o andamento aparece aqui.</small></div>}
      {referrals.map((item, index) => {
        const status = STATUS[item.status] ?? { label: item.status, tone: "" };
        return <article key={`${item.created_at}-${index}`} className="capp-card">
          <div className="capp-installment-head"><strong>{item.first_name}</strong><span className={`capp-pill ${status.tone}`}>{status.label}</span></div>
          <small className="capp-muted">{item.store} · {dayShort(localDay(item.created_at))}</small>
        </article>;
      })}
    </section>
  </>;
}
