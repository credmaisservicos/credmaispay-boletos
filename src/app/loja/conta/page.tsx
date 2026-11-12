import "./conta.css";
import { ShieldCheck, Store } from "lucide-react";
import { switchStore } from "@/app/actions/wave6";
import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

export default async function StoreAccountPage({ searchParams }: { searchParams: Promise<{ filial?: string }> }) {
  const { user, membership, storeName, client } = await requireStore(true);
  const { data: branches } = await client.rpc("my_branches");
  const list = (branches ?? []) as { store_id: string; name: string; role: string; current: boolean }[];
  const failed = (await searchParams).filial === "erro";
  const totp = verifiedFactor(user.factors), phone = verifiedFactor(user.factors, "phone");
  const protectedAccount = Boolean(totp || phone);
  return <div className="ls-account">
    <div className="page-content ob-page pb-0">
      <div className="ob-hello"><div><p>{storeName}</p><h1>Minha conta e segurança</h1></div></div>
      <section className={`ob-card ls-account-2fa${protectedAccount ? " is-on" : ""}`} aria-label="Verificação em duas etapas">
        <div className="ob-head"><h2><ShieldCheck size={16} className="mr-1 inline" aria-hidden="true" />Verificação em duas etapas</h2><span className="ob-chip is-on">{protectedAccount ? "Ativada" : "Desativada"}</span></div>
        {protectedAccount ? <p>Seu acesso pede um segundo código. Mantenha o aplicativo ou o telefone cadastrado com você.</p> : <>
          <p>Protege os documentos dos clientes mesmo se alguém descobrir sua senha. Leva cerca de um minuto:</p>
          <ol className="ls-account-steps"><li>Escolha abaixo o aplicativo autenticador ou o código por mensagem.</li><li>Leia o QR code ou confirme o telefone.</li><li>Digite o código recebido para concluir.</li></ol></>}
      </section>
    </div>
    <AccountPanel email={user.email ?? "—"} role={membership.role} storeName={storeName} since={user.created_at ? formatDateTime(user.created_at) : undefined} factor={verifiedFactor(user.factors)} phoneFactor={verifiedFactor(user.factors, "phone")} />
    {list.length > 1 && <div className="page-content pt-0">
      <section className="detail-card">
        <h2><Store size={15} className="mr-1 inline" />Suas lojas</h2><p>Você tem acesso a mais de uma loja (filiais). Troque para ver e vender pela outra.</p>
        {failed && <p className="form-error" role="alert">Não foi possível trocar de loja.</p>}
        <ul className="action-list">{list.map((branch) => <li key={branch.store_id} className="action-item">
          <div className="min-w-0"><strong>{branch.name}</strong><small>{branch.role === "store_admin" ? "Responsável" : "Funcionário"}{branch.current ? " · loja atual" : ""}</small></div>
          {!branch.current && <form action={switchStore}><input type="hidden" name="store_id" value={branch.store_id} /><button className="button-secondary" type="submit">Usar esta loja</button></form>}
        </li>)}</ul>
      </section>
    </div>}
  </div>;
}
