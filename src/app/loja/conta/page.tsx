import "./conta.css";
import Link from "next/link";
import { MonitorSmartphone, ShieldCheck, Store } from "lucide-react";
import { switchStore } from "@/app/actions/wave6";
import { signOutOtherStoreDevices } from "@/app/actions/store-edits";
import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { StoreToast } from "@/components/store/store-toast";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

export default async function StoreAccountPage({ searchParams }: { searchParams: Promise<{ filial?: string; sessoes?: string }> }) {
  const { user, membership, storeName, client } = await requireStore(true);
  const { data: branches } = await client.rpc("my_branches");
  const list = (branches ?? []) as { store_id: string; name: string; role: string; current: boolean }[];
  const query = await searchParams;
  const failed = query.filial === "erro";
  const totp = verifiedFactor(user.factors), phone = verifiedFactor(user.factors, "phone");
  const protectedAccount = Boolean(totp || phone);
  return <div className="ls-account">
    <div className="page-content ob-page pb-0">
      <header className="ob-hello om-rise"><div><p>{storeName} · Acesso</p><h1>Minha conta e segurança</h1><p>Seu e-mail, a senha e a verificação em duas etapas que protege os documentos dos clientes.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/tutorial/verificacao-duas-etapas">Guia: duas etapas</Link></div></header>
      <section className={`ob-card ls-account-2fa om-rise${protectedAccount ? " is-on" : ""}`} aria-label="Verificação em duas etapas">
        <div className="ls-shield">
          <svg viewBox="0 0 120 120" aria-hidden className="ls-shield-art">{protectedAccount
            ? <><circle cx="60" cy="60" r="52" pathLength="1000" className="om-draw" /><path d="M38 62 l15 15 l30 -32" pathLength="1000" className="om-draw" style={{ animationDelay: ".5s" }} /></>
            : <><circle cx="60" cy="60" r="52" className="is-off" /><path d="M60 34 v34 M60 82 v4" /></>}</svg>
          <div className="ls-shield-text">
            <div className="ob-head"><h2><ShieldCheck size={16} className="mr-1 inline" aria-hidden="true" />Verificação em duas etapas</h2><span className={`ob-chip${protectedAccount ? " is-on" : ""}`}>{protectedAccount ? "Ativada" : "Desativada"}</span></div>
            {protectedAccount ? <p>Seu acesso pede um segundo código{totp && phone ? " (aplicativo e telefone)" : totp ? " (aplicativo autenticador)" : " (código por mensagem)"}. Mantenha o aparelho cadastrado com você.</p> : <>
              <p>Protege os documentos dos clientes mesmo se alguém descobrir sua senha. Leva cerca de um minuto:</p>
              <ol className="ls-account-steps om-stagger"><li><b>1</b>Escolha abaixo o aplicativo autenticador ou o código por mensagem.</li><li><b>2</b>Leia o QR code ou confirme o telefone.</li><li><b>3</b>Digite o código recebido para concluir.</li></ol></>}
          </div>
        </div>
      </section>
    </div>
    <AccountPanel email={user.email ?? "—"} role={membership.role} storeName={storeName} since={user.created_at ? formatDateTime(user.created_at) : undefined} factor={verifiedFactor(user.factors)} phoneFactor={verifiedFactor(user.factors, "phone")} guidedMessageFactor />
    <div className="page-content pt-0">
      <StoreToast message={query.sessoes === "1" ? "Os outros aparelhos foram desconectados." : null} />
      <section className="detail-card om-rise" aria-labelledby="sessions-title">
        <h2 id="sessions-title"><MonitorSmartphone size={15} className="mr-1 inline" aria-hidden />Aparelhos conectados</h2>
        <p>Esqueceu a conta aberta em outro celular ou computador? Desconecte todos os outros de uma vez. Este aparelho continua conectado.</p>
        <div className="detail-data-grid">
          <div className="data-item"><small>Este aparelho</small><strong>Conectado agora{protectedAccount ? " · duas etapas confirmadas" : ""}</strong></div>
          {user.last_sign_in_at && <div className="data-item"><small>Última entrada com senha</small><strong>{formatDateTime(user.last_sign_in_at)}</strong></div>}
        </div>
        {query.sessoes === "erro" && <p className="form-error" role="alert">Não foi possível desconectar os outros aparelhos. Tente novamente.</p>}
        <div className="inline-actions mt-2"><ConfirmAction action={signOutOtherStoreDevices} hidden={{}} label="Sair de todos os outros aparelhos" warning="Quem estiver usando sua conta em outro celular ou computador precisará entrar de novo com senha e código." confirmLabel="Quero desconectar os outros aparelhos" /></div>
      </section>
    </div>
    {list.length > 1 && <div className="page-content pt-0">
      <section className="detail-card om-rise">
        <h2><Store size={15} className="mr-1 inline" aria-hidden />Suas lojas</h2><p>Você tem acesso a mais de uma loja (filiais). Troque para ver e vender pela outra.</p>
        {failed && <p className="form-error" role="alert">Não foi possível trocar de loja.</p>}
        <ul className="action-list ls-branches om-stagger">{list.map((branch) => <li key={branch.store_id} className={`action-item${branch.current ? " is-current" : ""}`}>
          <div className="min-w-0"><strong>{branch.current && <span className="om-live ls-here" aria-hidden />}{branch.name}</strong><small>{branch.role === "store_admin" ? "Responsável" : "Funcionário"}{branch.current ? " · loja atual" : ""}</small></div>
          {!branch.current && <form action={switchStore}><input type="hidden" name="store_id" value={branch.store_id} /><button className="button-secondary" type="submit">Usar esta loja</button></form>}
        </li>)}</ul>
      </section>
    </div>}
  </div>;
}
