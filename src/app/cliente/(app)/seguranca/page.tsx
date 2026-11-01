import { Download, LogOut, Smartphone } from "lucide-react";
import { logoutOtherDevices } from "@/app/actions/wave2";
import { customerRpc, customerToken } from "@/lib/customer/session";
import { dayLong, localDay } from "../format";

type Session = { id: string; user_agent: string | null; created_at: string; last_seen_at: string | null; current: boolean };
const device = (agent: string | null) => !agent ? "Aparelho" : /iphone|ipad/i.test(agent) ? "iPhone / iPad" : /android/i.test(agent) ? "Android" : /windows/i.test(agent) ? "Computador Windows" : /mac/i.test(agent) ? "Mac" : "Navegador";

/** Connected devices, sign out of the others and download of the customer's own data (LGPD). */
export default async function CustomerSecurityPage({ searchParams }: { searchParams: Promise<{ saiu?: string }> }) {
  const token = (await customerToken())!;
  const sessions = (await customerRpc<Session[]>("customer_sessions_list", { p_token: token })) ?? [];
  const signedOut = (await searchParams).saiu;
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
      <div className="capp-card-head"><Download size={18} /><h2>Meus dados (LGPD)</h2></div>
      <p className="capp-muted">Baixe uma cópia dos seus dados: cadastro, compras, parcelas, pedidos e avaliações. Para corrigir ou pedir exclusão, use o Atendimento.</p>
      <a className="capp-button is-secondary" href="/api/cliente/meus-dados">Baixar meus dados</a>
    </section>
  </>;
}
