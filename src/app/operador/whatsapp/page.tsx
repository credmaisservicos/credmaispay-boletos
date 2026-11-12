import Link from "next/link";
import { Send, Smartphone } from "lucide-react";
import { saveAlertPhones, sendWhatsAppTest } from "@/app/actions/whatsapp";
import { AutoRefresh } from "@/components/auto-refresh";
import { CountUp } from "@/components/operator/count-up";
import { PendingSubmit } from "@/components/pending-submit";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { getConnectQr, getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";
import "./whatsapp.css";

const MESSAGES: Record<string, string> = {
  telefones: "Confira os números: use DDD + número (até 10 números, separados por vírgula ou linha).",
  configuracao: "A conexão do WhatsApp ainda não foi configurada no servidor. Fale com o suporte técnico.",
  "sem-telefone": "Cadastre ao menos um número para receber os avisos.",
  envio: "A mensagem de teste não foi enviada. Confira se o WhatsApp está conectado.",
};

const STATES: Record<string, string> = { open: "Conectado", connecting: "Aguardando leitura do QR code", close: "Desconectado" };
const ALERT_LABEL: Record<string, string> = { sent: "Enviado", failed: "Falhou" };

/** WhatsApp of the crediário owner: channel panel with live status, QR code to connect and the alert phones. */
export default async function OperatorWhatsAppPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; teste?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const config = getEvolutionConfig();
  let state = "unknown";
  let qr: string | null = null;
  if (config) {
    try {
      state = await getConnectionState(config);
      if (state !== "open") qr = await getConnectQr(config);
    } catch {
      state = "unreachable";
    }
  }
  const [{ data: phones }, { data: settings }, { data: alerts }] = await Promise.all([
    client.rpc("operator_alert_phones"),
    client.from("platform_settings").select("overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("operator_whatsapp_alerts").select("id, status, created_at, sent_at, last_error_code").order("created_at", { ascending: false }).limit(10),
  ]);
  const phoneList = String(phones ?? "").split(",").filter(Boolean);
  const label = STATES[state] ?? (state === "unreachable" ? "Serviço do WhatsApp fora do ar" : "Não configurado");
  const message = params.erro ? MESSAGES[params.erro] : undefined;
  const list = alerts ?? [];
  const sent = list.filter((alert) => alert.status === "sent").length, failed = list.filter((alert) => alert.status === "failed").length;
  const canTest = state === "open" && phoneList.length > 0;

  return <div className="page-content ob-page">
    {/* Waiting for the QR code to be read: look again every few seconds so the page flips to "Conectado" by itself. */}
    <AutoRefresh seconds={state === "connecting" || state === "close" ? 5 : 30} />
    <header className="ob-hello"><div><p>Sistema</p><h1>WhatsApp</h1></div>
      <div className="ob-acts"><Link href="/operador/cobrancas/lembretes" className="ob-btn">Ver lembretes</Link></div></header>
    <p className="ob-quiet">Número da CredMaisPay: envia os lembretes de cobrança aos clientes e avisa você quando chega uma nova solicitação. As lojas não usam o WhatsApp.</p>
    {params.salvo && <div className="info-banner" role="status">Números de aviso salvos.</div>}
    {params.teste && <div className="info-banner" role="status">Mensagem de teste enviada. Confira se ela chegou nos números cadastrados.</div>}
    {params.erro && <div className="form-error" role="alert">{message ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}

    <div className="ob-grid wa-grid">
      <section className="ob-card ob-dark wa-status" aria-label="Situação do WhatsApp">
        <div className="ob-head"><h2>Conexão</h2><Smartphone size={18} aria-hidden="true" /></div>
        <p className="wa-state">{state === "open" ? <span className="om-live" aria-hidden="true" /> : <span className="wa-off" aria-hidden="true" />}<strong>{label}</strong></p>
        <p className="ob-quiet">{config ? `Instância ${config.instance} · confere sozinho${state === "open" ? " a cada 30 s" : " a cada 5 s"}` : "Sem configuração no servidor."}</p>
        <dl className="wa-facts">
          <div><dt>Números de aviso</dt><dd className="ob-big"><CountUp value={phoneList.length} /></dd></div>
          <div><dt>Lembretes a clientes</dt><dd>No vencimento e com {((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} dia(s) de atraso</dd></div>
        </dl>
      </section>
      <section className="ob-card wa-last" aria-label="Últimos 10 avisos">
        <div className="ob-head"><h2>Últimos 10 avisos</h2></div>
        <div className="ob-kpi"><div><strong className="ob-big"><CountUp value={sent} /></strong><small>enviados</small></div><div><strong className="ob-big wa-bad"><CountUp value={failed} /></strong><small>falharam</small></div><div><strong className="ob-big"><CountUp value={list.length - sent - failed} /></strong><small>na fila</small></div></div>
      </section>
      {state !== "open" && <section className="ob-card wa-qr">
        <div className="ob-head"><div><h2>Conectar o número</h2><p>No celular da CredMaisPay: WhatsApp, Aparelhos conectados, Conectar aparelho. Leia o código; ele expira em cerca de 1 minuto e a página o renova.</p></div></div>
        {qr
          // eslint-disable-next-line @next/next/no-img-element -- data URL from the Evolution API
          ? <img src={qr} alt="QR code para conectar o WhatsApp" width={240} height={240} />
          : <p className="ob-ghost">QR code indisponível agora. A página tenta de novo em instantes.</p>}
      </section>}
      <section className="ob-card wa-phones">
        <div className="ob-head"><div><h2>Números que recebem os avisos</h2><p>Quem recebe no WhatsApp cada nova solicitação (ou reenvio após pedido de informação), com loja, protocolo, valor e link para analisar.</p></div></div>
        <form action={saveAlertPhones} className="decision-form">
          <div className="form-field"><label htmlFor="phones">Celulares com DDD (um por linha)</label><textarea id="phones" name="phones" rows={4} defaultValue={phoneList.map((phone) => phone.replace(/^55/, "")).join("\n")} placeholder="11999998888" inputMode="tel" /></div>
          <PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar números</PendingSubmit>
        </form>
        <form action={sendWhatsAppTest} className="wa-test"><PendingSubmit className="button-secondary" pendingLabel="Enviando…" disabled={!canTest}><Send size={14} aria-hidden="true" /> Enviar mensagem de teste</PendingSubmit>
          {!canTest && <small className="form-microcopy">{state !== "open" ? "Conecte o número primeiro para enviar o teste." : "Cadastre e salve ao menos um número para enviar o teste."}</small>}</form>
      </section>
      <section className="ob-card wa-history">
        <div className="ob-head"><div><h2>Avisos de solicitação</h2><p>Saem em até 1 minuto depois que a loja envia a solicitação.</p></div></div>
        {list.length === 0 ? <p className="ob-ghost">Nenhum aviso ainda. Quando uma loja enviar uma solicitação, o aviso aparece aqui.</p>
          : <ol className="timeline">{list.map((alert) => <li key={alert.id}>
            <strong>{ALERT_LABEL[alert.status] ?? "Na fila"}</strong>
            {alert.last_error_code && <span>Código do erro: {alert.last_error_code}</span>}
            <small>{formatDateTime(alert.sent_at ?? alert.created_at)}</small>
          </li>)}</ol>}
      </section>
    </div>
  </div>;
}
