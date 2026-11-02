import { Bell, Download, Fingerprint, LogOut, Smartphone } from "lucide-react";
import { logoutOtherDevices } from "@/app/actions/wave2";
import { removePasskey, setContactPreference } from "@/app/actions/wave5";
import { EnablePasskey } from "./passkeys";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";

type Session = { id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean };
const device = (agent: string | null) => !agent ? "Aparelho" : /iphone|ipad/i.test(agent) ? "iPhone / iPad" : /android/i.test(agent) ? "Android" : /windows/i.test(agent) ? "Computador Windows" : /mac/i.test(agent) ? "Mac" : "Navegador";

/** Connected devices, sign out of the others and download of the customer's own data (LGPD). */
export default async function CustomerSecurityPage({ searchParams }: { searchParams: Promise<{ saiu?: string; preferencia?: string; biometria?: string }> }) {
  const token = (await customerToken())!;
  const sessions = (await customerRpc<Session[]>("customer_sessions_list", { p_token: token })) ?? [];
  const query = await searchParams;
  const signedOut = query.saiu;
  const passkeys = (await customerRpc<{ id: string; device_name: string | null; created_at: string; last_used_at: string | null }[]>("customer_passkeys_list", { p_token: token })) ?? [];
  const prefs = await customerRpc<{ whatsapp: boolean; email: boolean; blocked_all: boolean }>("customer_contact_prefs", { p_token: token });
  return <>
    <h1 className="capp-title">Segurança e privacidade</h1>
    {signedOut && <p className="capp-toast is-good" role="status">Os outros aparelhos foram desconectados.</p>}
    <section className="capp-card">
      <div className="capp-card-head"><Smartphone size={18} /><h2>Aparelhos conectados</h2></div>
      <div className="capp-list">{sessions.map((session) => <div key={session.id} className="capp-row">
        <span className="capp-row-icon"><Smartphone size={18} /></span>
        <span className="capp-row-main"><strong>{device(session.user_agent)}{session.current ? " · este aparelho" : ""}</strong><small>Entrou em {dayLong(localDay(session.created_at))}{session.last_seen_at ? ` · último uso ${dayLong(localDay(session.last_seen_at))}` : ""}</small></span>
      </div>)}</div>
      {sessions.length > 1 && <form action={logoutOtherDevices}><button className="capp-button is-secondary" type="submit"><LogOut size={16} /> Sair dos outros aparelhos</button></form>}
      <p className="capp-muted">Não reconhece um aparelho? Saia dos outros e fale com a CredMaisPay.</p>
    </section>
    <section className="capp-card">
      <div className="capp-card-head"><Fingerprint size={18} /><h2>Entrar com biometria</h2></div>
      <p className="capp-muted">Use a digital ou o rosto do celular para entrar, sem esperar código. A biometria fica só no seu aparelho; a CredMaisPay não recebe a sua digital.</p>
      {query.biometria && <p className="capp-toast is-good" role="status">Aparelho removido.</p>}
      {passkeys.length > 0 && <div className="capp-list">{passkeys.map((key) => <form key={key.id} action={removePasskey} className="capp-row">
        <input type="hidden" name="id" value={key.id} />
        <span className="capp-row-icon"><Fingerprint size={18} /></span>
        <span className="capp-row-main"><strong>{key.device_name ?? "Aparelho"}</strong><small>Ativado em {dayLong(localDay(key.created_at))}{key.last_used_at ? ` · último uso ${dayLong(localDay(key.last_used_at))}` : ""}</small></span>
        <button className="capp-button is-secondary" type="submit">Remover</button>
      </form>)}</div>}
      <EnablePasskey />
    </section>
    {query.preferencia && <p className="capp-toast is-good" role="status">Preferência salva.</p>}
    {prefs && <section className="capp-card">
      <div className="capp-card-head"><Bell size={18} /><h2>Como falamos com você</h2></div>
      <p className="capp-muted">Lembretes de vencimento, boletos e avisos de cobrança. Se desligar os dois, você só vê as informações aqui no app.</p>
      <div className="capp-list">{([["whatsapp", "WhatsApp"], ["email", "E-mail"]] as const).map(([channel, label]) => <form key={channel} action={setContactPreference} className="capp-row">
        <input type="hidden" name="channel" value={channel} /><input type="hidden" name="allowed" value={prefs[channel] ? "no" : "yes"} />
        <span className="capp-row-main"><strong>{label}</strong><small>{prefs[channel] ? "Ligado" : "Desligado"}</small></span>
        {!prefs.blocked_all && <button className="capp-button is-secondary" type="submit">{prefs[channel] ? "Desligar" : "Ligar"}</button>}
      </form>)}</div>
      {prefs.blocked_all && <p className="capp-muted">Os contatos foram pausados pela CredMaisPay a seu pedido. Para voltar a receber, fale com o Atendimento.</p>}
    </section>}
    <section className="capp-card">
      <div className="capp-card-head"><Download size={18} /><h2>Meus dados (LGPD)</h2></div>
      <p className="capp-muted">Baixe uma cópia dos seus dados: cadastro, compras, parcelas, pedidos e avaliações. Para corrigir ou pedir exclusão, use o Atendimento.</p>
      <a className="capp-button is-secondary" href="/api/cliente/meus-dados">Baixar meus dados</a>
    </section>
  </>;
}
