import { SettingsHeading } from "@/components/chronicle/page-header";
import "./conta.css";
import Link from "next/link";
import { MonitorSmartphone } from "lucide-react";
import { signOutOtherStoreDevices } from "@/app/actions/store-edits";
import { AccountPanel, verifiedFactor } from "@/components/account-panel";
import { ConfirmAction } from "@/components/confirm-action";
import { StoreToast } from "@/components/store/store-toast";
import { requireStore } from "@/lib/store/context";
import { formatDateTime } from "@/lib/ui/labels";

export default async function StoreAccountPage({ searchParams }: { searchParams: Promise<{ sessoes?: string }> }) {
  const { user, membership, storeName } = await requireStore(true);
  const query = await searchParams;
  const totp = verifiedFactor(user.factors), phone = verifiedFactor(user.factors, "phone");
  const protectedAccount = Boolean(totp || phone);
  return <div className="ls-account settings-stack">
    <SettingsHeading title="Minha conta e segurança" description="Gerencie e-mail, senha, verificação em duas etapas e aparelhos conectados." />
    <AccountPanel email={user.email ?? "—"} role={membership.role} storeName={storeName} since={user.created_at && Date.parse(user.created_at) > 0 ? formatDateTime(user.created_at) : "—"} phoneFactor={verifiedFactor(user.factors, "phone")} guidedMessageFactor />
    <div className="settings-stack">
      <StoreToast message={query.sessoes === "1" ? "Os outros aparelhos foram desconectados." : null} />
      <section className="settings-card" id="aparelhos" aria-labelledby="sessions-title">
        <h2 id="sessions-title"><MonitorSmartphone size={15} className="mr-1 inline" aria-hidden />Aparelhos conectados</h2>
        <p>Esqueceu a conta aberta em outro celular ou computador? Desconecte todos os outros de uma vez. Este aparelho continua conectado.</p>
        <div className="detail-data-grid">
          <div className="data-item"><small>Este aparelho</small><strong>Conectado agora{protectedAccount ? " · duas etapas confirmadas" : ""}</strong></div>
          {user.last_sign_in_at && <div className="data-item"><small>Última entrada com senha</small><strong>{formatDateTime(user.last_sign_in_at)}</strong></div>}
        </div>
        {query.sessoes === "erro" && <p className="form-error" role="alert">Não foi possível confirmar a saída dos outros aparelhos. Tente de novo. Se continuar, <Link className="row-subtle-link" href="/loja/suporte?novo=1#novo">fale com a CredCompras</Link>.</p>}
        <div className="inline-actions mt-2"><ConfirmAction action={signOutOtherStoreDevices} hidden={{}} label="Sair de todos os outros aparelhos" warning="Quem estiver usando sua conta em outro celular ou computador precisará entrar de novo com senha e código." confirmLabel="Quero desconectar os outros aparelhos" /></div>
      </section>
    </div>
  </div>;
}
