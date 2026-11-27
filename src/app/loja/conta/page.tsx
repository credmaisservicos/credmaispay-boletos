import "./conta.css";
import Link from "next/link";
import { z } from "zod";
import { MonitorSmartphone, ShieldCheck, Store } from "lucide-react";
import { signOutOtherStoreDevices } from "@/app/actions/store-edits";
import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { StoreToast } from "@/components/store/store-toast";
import { requireStore } from "@/lib/store/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime } from "@/lib/ui/labels";

const checklistSteps = [
  ["contrato", "Contrato da loja"], ["documentos", "Documentos da loja"],
  ["treinamento", "Treinamento da equipe"], ["material", "Material de divulgação"], ["visita", "Visita à loja"],
] as const;
const checklistSchema = z.object({
  contrato: z.boolean(), documentos: z.boolean(), treinamento: z.boolean(), material: z.boolean(), visita: z.boolean(),
  payout_status: z.enum(["verified", "unverified", "missing"]), payout_required: z.boolean(),
});

export default async function StoreAccountPage({ searchParams }: { searchParams: Promise<{ sessoes?: string }> }) {
  const { user, membership, storeName, unit, client, storeId } = await requireStore(true);
  const showOnboarding = membership.role === "store_admin" && !(await isPreviewMode());
  const [query, terms, matrix, onboarding] = await Promise.all([
    searchParams,
    membership.role === "store_admin" ? client.from("store_terms_pilot").select("enabled").eq("store_id", storeId).maybeSingle() : { data: null },
    membership.role === "store_admin" ? client.rpc("store_terms_matrix_history") : { data: null },
    showOnboarding ? client.rpc("store_onboarding_status") : { data: null, error: null },
  ]);
  const checklist = checklistSchema.safeParse(onboarding.data);
  const totp = verifiedFactor(user.factors), phone = verifiedFactor(user.factors, "phone");
  const protectedAccount = Boolean(totp || phone);
  return <div className="ls-account">
    <div className="page-content ob-page pb-0">
      <header className="ob-hello om-rise"><div><p>{storeName} · Acesso</p><h1>Minha conta e segurança</h1><p>Seu e-mail, a senha e a verificação em duas etapas que protege os documentos dos clientes.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/tutorial/verificacao-duas-etapas">Guia: duas etapas</Link></div></header>
      <nav className="ob-chips" aria-label="Seções da conta">
        <Link className="ob-chip" href="#dados-de-acesso">E-mail</Link>
        <Link className="ob-chip" href="#trocar-senha">Senha</Link>
        <Link className="ob-chip" href="#aparelhos">Aparelhos</Link>
        {(terms.data?.enabled || Boolean(matrix.data?.length)) && <Link className="ob-chip" href="/loja/contratos">Contratos da loja</Link>}
        {showOnboarding && <Link className="ob-chip" href="#credenciamento">Credenciamento</Link>}
        {unit.multi && <Link className="ob-chip" href="#unidades">Unidades</Link>}
      </nav>
      <section className={`ob-card ls-account-2fa om-rise${protectedAccount ? " is-on" : ""}`} aria-label="Verificação em duas etapas">
        <div className="ls-shield">
          <svg viewBox="0 0 120 120" aria-hidden className="ls-shield-art">{protectedAccount
            ? <><circle cx="60" cy="60" r="52" pathLength="1000" className="om-draw" /><path d="M38 62 l15 15 l30 -32" pathLength="1000" className="om-draw" style={{ animationDelay: ".5s" }} /></>
            : <><circle cx="60" cy="60" r="52" className="is-off" /><path d="M60 34 v34 M60 82 v4" /></>}</svg>
          <div className="ls-shield-text">
            <div className="ob-head"><h2><ShieldCheck size={16} className="mr-1 inline" aria-hidden="true" />Verificação em duas etapas</h2><span className={`ob-chip${protectedAccount ? " is-on" : ""}`}>{protectedAccount ? "Ativada" : "Desativada"}</span></div>
            {protectedAccount ? <p>Seu acesso pede um segundo código{totp && phone ? " (aplicativo e telefone)" : totp ? " (aplicativo autenticador)" : " (código por mensagem)"}. Mantenha o aparelho cadastrado com você.</p> : <p>Escolha como receber o segundo código para proteger o acesso aos documentos dos clientes.</p>}
            <div className="ob-acts">
              <Link className="ob-btn" href="#app-autenticador">Aplicativo autenticador</Link>
              <Link className="ob-btn" href="#codigo-mensagem">Código por mensagem</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
    <AccountPanel email={user.email ?? "—"} role={membership.role} storeName={storeName} since={user.created_at ? formatDateTime(user.created_at) : undefined} factor={verifiedFactor(user.factors)} phoneFactor={verifiedFactor(user.factors, "phone")} guidedMessageFactor />
    <div className="page-content pt-0">
      <StoreToast message={query.sessoes === "1" ? "Os outros aparelhos foram desconectados." : null} />
      {showOnboarding && <section className="detail-card mb-3" id="credenciamento">
        <h2>Credenciamento da unidade</h2>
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
      </section>}
      <section className="detail-card om-rise" id="aparelhos" aria-labelledby="sessions-title">
        <h2 id="sessions-title"><MonitorSmartphone size={15} className="mr-1 inline" aria-hidden />Aparelhos conectados</h2>
        <p>Esqueceu a conta aberta em outro celular ou computador? Desconecte todos os outros de uma vez. Este aparelho continua conectado.</p>
        <div className="detail-data-grid">
          <div className="data-item"><small>Este aparelho</small><strong>Conectado agora{protectedAccount ? " · duas etapas confirmadas" : ""}</strong></div>
          {user.last_sign_in_at && <div className="data-item"><small>Última entrada com senha</small><strong>{formatDateTime(user.last_sign_in_at)}</strong></div>}
        </div>
        {query.sessoes === "erro" && <p className="form-error" role="alert">Não foi possível confirmar a saída dos outros aparelhos. Tente de novo. Se continuar, <Link className="row-subtle-link" href="/loja/suporte?novo=1#novo">fale com a CredMaisPay</Link>.</p>}
        <div className="inline-actions mt-2"><ConfirmAction action={signOutOtherStoreDevices} hidden={{}} label="Sair de todos os outros aparelhos" warning="Quem estiver usando sua conta em outro celular ou computador precisará entrar de novo com senha e código." confirmLabel="Quero desconectar os outros aparelhos" /></div>
      </section>
    </div>
    {unit.multi && <div className="page-content pt-0">
      <section className="detail-card om-rise" id="unidades">
        <h2><Store size={15} className="mr-1 inline" aria-hidden />Suas unidades</h2><p>Você tem acesso a mais de uma unidade com este mesmo login. Cada uma tem dados, equipe e mensalidade próprios.</p>
        <p className="mt-2"><Link className="button-secondary" href="/unidades">Ver e trocar de unidade</Link></p>
      </section>
    </div>}
  </div>;
}
