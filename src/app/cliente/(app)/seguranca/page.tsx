import { Bell, Download, Fingerprint, Scale, Smartphone } from "lucide-react";
import { logoutOtherDevices } from "@/app/actions/wave2";
import { removePasskey, setContactPreference } from "@/app/actions/wave5";
import { EnablePasskey } from "./passkeys";
import { requestLgpd, revokeSession } from "./actions";
import { customerRpc, customerSessions, customerToken } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";
import { PushToggle } from "@/components/push-toggle";
import { vapidPublicKey } from "@/lib/push/send";
import { PushReminderPreference } from "./push-reminder-preference";
import { loadCustomerContacts } from "@/app/actions/customer-contacts";
import { CustomerContactVerification } from "@/components/customer-contact-verification";
import { CustomerContactHistory } from "@/components/customer-contact-history";
import { BackToAccount } from "../back-to-account";
import { ConfirmAction } from "@/components/confirm-action";
import { CONTACT_PREFERENCES_ANCHOR } from "@/lib/customer/contact-preferences";
import { usableCustomerEmail } from "@/lib/customer/email";
import { CustomerTransferConsents } from "./transfer-consents";
import { CustomerRepurchaseConsents } from "./repurchase-consents";

type Session = { id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean; expires_at?: string; remembered?: boolean };
type LgpdRequest = { id: string; kind: string; status: string; created_at: string; due_on: string; resolved_at: string | null; resolution: string | null };
const LGPD_KINDS: Record<string, string> = { acesso: "Acesso aos meus dados", correcao: "Correção de dados", exclusao: "Exclusão dos meus dados", revogacao: "Revogação de consentimento" };
const LGPD_RESULTS: Record<string, string> = {
  ok: "Pedido enviado. A CredCompras responde em até 15 dias.", exists: "Você já tem um pedido desse tipo em andamento.",
  too_many: "Muitos pedidos hoje. Tente amanhã.", invalid: "Não foi possível enviar. Confira os dados e tente de novo.",
};
const hourMinute = (iso: string) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
/** How long the device stays signed in (30 days when remembered, 12 hours otherwise). */
const lifetime = (session: Session) => !session.expires_at ? "" : session.remembered
  ? ` · lembrado até ${dayLong(localDay(session.expires_at))}` : ` · conexão temporária até ${hourMinute(session.expires_at)}`;
const device = (agent: string | null) => !agent ? "Aparelho" : /iphone|ipad/i.test(agent) ? "iPhone / iPad" : /android/i.test(agent) ? "Android" : /windows/i.test(agent) ? "Computador Windows" : /mac/i.test(agent) ? "Mac" : "Navegador";

/** Connected devices, sign out of the others and download of the customer's own data (LGPD). */
export default async function CustomerSecurityPage({ searchParams }: { searchParams: Promise<{ saiu?: string; preferencia?: string; biometria?: string; lgpd?: string; erro?: string; transferencia?: string; recompra?: string }> }) {
  const token = await customerToken();
  const [sessionRows, passkeyRows, prefs, pushPrefs, lgpdRows, query, contactInfo, transfers, repurchaseConsents] = await Promise.all([
    token ? customerSessions(token) : customerRpc<Session[]>("customer_sessions_list", { p_token: token }),
    customerRpc<{ id: string; device_name: string | null; created_at: string; last_used_at: string | null }[]>("customer_passkeys_list", { p_token: token }),
    customerRpc<{ whatsapp: boolean; email: boolean; blocked_all: boolean }>("customer_contact_prefs", { p_token: token }),
    token ? customerRpc<{ days_before: number; blocked_all: boolean }>("customer_push_prefs", { p_token: token }) : null,
    customerRpc<LgpdRequest[]>("customer_lgpd_requests", { p_token: token }),
    searchParams,
    loadCustomerContacts(),
    token ? customerRpc<unknown>("customer_network_transfers", { p_token: token }) : null,
    token ? customerRpc<unknown>("customer_repurchase_consents", { p_token: token }) : null,
  ]);
  const sessions = sessionRows ?? [];
  const passkeys = passkeyRows ?? [];
  const lgpdRequests = lgpdRows ?? [];
  const signedOut = query.saiu;
  const pushKey = vapidPublicKey();
  const pushUnavailable = !token ? "Na demonstração, os lembretes ficam desativados e nenhuma preferência é salva."
    : !pushKey ? "Os avisos push estão indisponíveis no momento."
    : !pushPrefs ? "Não foi possível carregar esta preferência. Tente novamente em instantes." : null;
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Segurança e privacidade</h1><p>Seus contatos, aparelhos conectados e lembretes.</p></div>
    {query.erro && <p className="capp-toast is-bad" role="alert">Não foi possível concluir a ação. Tente novamente em instantes.</p>}
    {signedOut && <p className="capp-toast is-good" role="status">Aparelho desconectado.</p>}
    <section className="grid gap-3" aria-labelledby="security-access"><div className="capp-section-head"><h2 id="security-access">Seu acesso</h2></div>
    <section className="capp-card" id="contatos">
      <div className="capp-card-head"><Smartphone size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Meus contatos de acesso</h3></div>
      {contactInfo ? <>
        <p className="capp-muted">Telefone: {contactInfo.phone} · E-mail: {usableCustomerEmail(contactInfo.email) ?? "Sem e-mail cadastrado"}</p>
        <CustomerContactVerification active={contactInfo.history.find((change) => change.status === "active" && !change.expired)} />
        <CustomerContactHistory history={contactInfo.history} />
      </> : <p className="capp-muted" role="status">{token ? "Não foi possível carregar seus contatos. Atualize a página para tentar novamente." : "Na demonstração, a troca de contatos fica desativada."}</p>}
    </section>
    <section className="capp-card">
      <div className="capp-card-head"><Smartphone size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Aparelhos conectados</h3></div>
      <div className="capp-list">{sessions.map((session) => <form key={session.id} action={revokeSession} className="capp-row">
        <input type="hidden" name="id" value={session.id} />{session.current && <input type="hidden" name="current" value="1" />}
        <span className="capp-row-icon"><Smartphone size={18} /></span>
        <span className="capp-row-main"><strong>{device(session.user_agent)}{session.current ? " · este aparelho" : ""}</strong><small>Entrou em {dayLong(localDay(session.created_at))}{session.last_seen_at ? ` · último uso ${dayLong(localDay(session.last_seen_at))}` : ""}{lifetime(session)}</small></span>
        <button className="capp-button is-secondary" type="submit">{session.current ? "Sair" : "Desconectar"}</button>
      </form>)}</div>
      {sessions.length > 1 && <ConfirmAction action={logoutOtherDevices} hidden={{}} label="Sair dos outros aparelhos" warning="Outros aparelhos precisarão entrar de novo. Esta sessão continua conectada." confirmLabel="Confirmo que quero desconectar os outros aparelhos." />}
      <p className="capp-muted">Não reconhece um aparelho? Desconecte e fale com a CredCompras. Para ficar conectado por 30 dias, marque &ldquo;Manter conectado neste aparelho&rdquo; ao entrar; sem isso, a conexão dura 12 horas.</p>
    </section>
    <section className="capp-card">
      <div className="capp-card-head"><Fingerprint size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Entrar com biometria</h3></div>
      <p className="capp-muted">Use a digital ou o rosto do celular para entrar, sem esperar código. A biometria fica só no seu aparelho; a CredCompras não recebe a sua digital.</p>
      {query.biometria && <p className="capp-toast is-good" role="status">Aparelho removido.</p>}
      {passkeys.length > 0 && <div className="capp-list">{passkeys.map((key) => <div key={key.id} className="capp-row">
        <span className="capp-row-icon"><Fingerprint size={18} /></span>
        <span className="capp-row-main"><strong>{key.device_name ?? "Aparelho"}</strong><small>Ativado em {dayLong(localDay(key.created_at))}{key.last_used_at ? ` · último uso ${dayLong(localDay(key.last_used_at))}` : ""}</small></span>
        <ConfirmAction action={removePasskey} hidden={{ id: key.id }} label="Remover biometria" warning="Este aparelho deixa de entrar com biometria. Ainda é possível entrar com um código de acesso." confirmLabel="Confirmo que quero remover esta forma de acesso." />
      </div>)}</div>}
      <EnablePasskey />
    </section>
    </section>
    <section className="grid gap-3" aria-labelledby="security-communications"><div className="capp-section-head"><h2 id="security-communications">Comunicações</h2></div>
    {query.preferencia && <p className="capp-toast is-good" role="status">Preferência salva.</p>}
    <section className="capp-card" id={CONTACT_PREFERENCES_ANCHOR}>
      <div className="capp-card-head"><Bell size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Como falamos com você</h3></div>
      <p className="capp-muted">Lembretes de vencimento, boletos e avisos de cobrança por WhatsApp e e-mail. Os avisos push são configurados separadamente abaixo.</p>
      {prefs ? <div className="capp-list">{([["whatsapp", "WhatsApp"], ["email", "E-mail"]] as const).map(([channel, label]) => <form key={channel} action={setContactPreference} className="capp-row">
        <input type="hidden" name="channel" value={channel} /><input type="hidden" name="allowed" value={prefs[channel] ? "no" : "yes"} />
        <span className="capp-row-main"><strong>{label}</strong><small>{prefs[channel] ? "Ligado" : "Desligado"}</small></span>
        {!prefs.blocked_all && <button className="capp-button is-secondary" type="submit">{prefs[channel] ? "Desligar" : "Ligar"}</button>}
      </form>)}</div> : <p className="capp-muted" role="status">{token ? "Não foi possível carregar suas preferências. Atualize a página para tentar novamente." : "Na demonstração, as preferências de contato ficam desativadas."}</p>}
      {prefs?.blocked_all && <p className="capp-muted">Os contatos foram pausados pela CredCompras a seu pedido. Para voltar a receber, fale com o Atendimento.</p>}
    </section>
    <section className="capp-card" id="lembretes">
      <div className="capp-card-head"><Bell size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Lembretes no celular</h3></div>
      {pushKey && token && <div className="capp-list"><PushToggle area="customer" publicKey={pushKey} /></div>}
      <PushReminderPreference daysBefore={pushPrefs?.days_before ?? null} unavailable={pushUnavailable} />
      {pushPrefs?.blocked_all && <p className="capp-muted">Os contatos estão pausados a seu pedido. Os lembretes push também ficam pausados, mesmo com uma antecedência salva. Para voltar a receber, fale com o Atendimento.</p>}
    </section>
    {token && <CustomerRepurchaseConsents data={repurchaseConsents} outcome={query.recompra} />}
    </section>
    <section className="grid gap-3" aria-labelledby="security-data"><div className="capp-section-head"><h2 id="security-data">Meus dados</h2></div>
    <section className="capp-card">
      <div className="capp-card-head"><Download size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Cópia dos meus dados (LGPD)</h3></div>
      <p className="capp-muted">Baixe uma cópia dos seus dados: cadastro, compras, parcelas, pedidos e avaliações. Para corrigir ou pedir exclusão, use Seus direitos (LGPD), logo abaixo.</p>
      <a className="capp-button is-secondary" href="/api/cliente/meus-dados">Baixar meus dados</a>
    </section>
    {token && <CustomerTransferConsents data={transfers} outcome={query.transferencia} />}
    <section className="capp-card" id="lgpd">
      <div className="capp-card-head"><Scale size={18} /><h3 className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Seus direitos (LGPD)</h3></div>
      <p className="capp-muted">Peça acesso aos seus dados, a correção de algo errado, a exclusão ou a revogação de um consentimento. A CredCompras responde em até 15 dias.</p>
      <p className="capp-muted">Exclusão: os dados ficam guardados enquanto houver pagamentos em aberto e pelo prazo de guarda exigido por lei. Depois disso, os seus dados pessoais são anonimizados.</p>
      {query.lgpd && <p className={`capp-toast ${query.lgpd === "ok" ? "is-good" : "is-bad"}`} role={query.lgpd === "ok" ? "status" : "alert"}>{LGPD_RESULTS[query.lgpd] ?? LGPD_RESULTS.invalid}</p>}
      <form action={requestLgpd} className="capp-form">
        <label htmlFor="lgpd-kind">O que você quer pedir?</label>
        <select id="lgpd-kind" name="kind" defaultValue="acesso">{Object.entries(LGPD_KINDS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
        <label htmlFor="lgpd-note">Detalhes (opcional)</label>
        <textarea id="lgpd-note" name="note" rows={3} maxLength={2000} placeholder="Ex.: meu endereço está errado no cadastro." />
        <button className="capp-button is-secondary" type="submit">Enviar pedido</button>
      </form>
      {lgpdRequests.length > 0 && <div className="capp-list">{lgpdRequests.map((item) => <div key={item.id} className="capp-row">
        <span className="capp-row-main"><strong>{LGPD_KINDS[item.kind] ?? item.kind}</strong><small>{dayLong(localDay(item.created_at))}{item.status === "open" ? ` · prazo: ${item.due_on.split("-").reverse().slice(0, 2).join("/")}` : item.resolution ? ` · ${item.resolution}` : ""}</small></span>
        <span className={`capp-pill ${item.status === "open" ? "is-info" : item.status === "done" ? "is-good" : "is-bad"}`}>{item.status === "open" ? "Em andamento" : item.status === "done" ? "Concluído" : "Negado"}</span>
      </div>)}</div>}
    </section>
    </section>
  </>;
}
