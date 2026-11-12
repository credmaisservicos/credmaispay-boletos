import { RefreshCw, Send, Smartphone } from "lucide-react";
import { saveAlertPhones, sendWhatsAppTest } from "@/app/actions/whatsapp";
import { RingChart } from "@/components/charts";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { getConnectQr, getConnectionState, getEvolutionConfig } from "@/lib/whatsapp/evolution";

const MESSAGES: Record<string, string> = {
  telefones: "Confira os números: use DDD + número (até 10 números, separados por vírgula ou linha).",
  configuracao: "A conexão do WhatsApp ainda não foi configurada no servidor. Fale com o suporte técnico.",
  "sem-telefone": "Cadastre ao menos um número para receber os avisos.",
  envio: "A mensagem de teste não foi enviada. Confira se o WhatsApp está conectado.",
};

const STATES: Record<string, { label: string; tone: string }> = {
  open: { label: "Conectado", tone: "status-approved" },
  connecting: { label: "Aguardando leitura do QR code", tone: "status-pending" },
  close: { label: "Desconectado", tone: "status-declined" },
};

/** WhatsApp of the crediário owner: customer billing reminders and alerts of new applications. */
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
  const status = STATES[state] ?? { label: state === "unreachable" ? "Serviço do WhatsApp fora do ar" : "Não configurado", tone: "status-review" };
  const message = params.erro ? MESSAGES[params.erro] : undefined;

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>WhatsApp</h1><p>Número da CredMaisPay: envia os lembretes de cobrança aos clientes e avisa você quando chega uma nova solicitação. As lojas não usam o WhatsApp.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Números de aviso salvos.</div>}
    {params.teste && <div className="info-banner" role="status">Mensagem de teste enviada. Confira se ela chegou nos números cadastrados.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{message ?? "Não foi possível concluir. Confira os dados e tente de novo; se continuar, atualize a página."}</div>}

    <div className="wa-band">
      <section className={`wa-hero${state === "open" ? " is-open" : ""}`} aria-label="Situação do WhatsApp">
        <span className="wa-hero-icon" aria-hidden="true"><Smartphone size={22} /></span>
        <div><small>Conexão</small><strong>{status.label}</strong><span>{config ? `Instância ${config.instance}` : "Sem configuração no servidor"}</span></div>
        <dl>
          <div><dt>Números de aviso</dt><dd>{phoneList.length}</dd></div>
          <div><dt>Lembretes a clientes</dt><dd>No vencimento e com {((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} dia(s) de atraso</dd></div>
        </dl>
        <a href="/operador/cobrancas/lembretes" className="button-secondary">Ver lembretes</a>
      </section>
      {(() => { const list = alerts ?? [], sent = list.filter((alert) => alert.status === "sent").length, failed = list.filter((alert) => alert.status === "failed").length;
        return <section className="panel p-4"><RingChart title="Últimos 10 avisos" share={list.length ? sent / list.length : 0} center={String(sent)} centerLabel="enviados" rows={[{ label: "Enviados", display: String(sent), tone: "solid" }, { label: "Falharam", display: String(failed), tone: "bad" }, { label: "Na fila", display: String(list.length - sent - failed), tone: "hollow" }]} /></section>; })()}
    </div>

    <div className="detail-main">
      <div className="side-stack">
        {state !== "open" && <section className="detail-card action-card">
          <h2>Conectar o número</h2>
          <p>No celular do número da CredMaisPay: WhatsApp → Aparelhos conectados → Conectar aparelho, e leia o código. Ele expira em cerca de 1 minuto.</p>
          {qr
            // eslint-disable-next-line @next/next/no-img-element -- data URL from the Evolution API
            ? <img src={qr} alt="QR code para conectar o WhatsApp" width={280} height={280} className="mx-auto block rounded-lg border border-line bg-white p-2" />
            : <p className="text-xs text-muted">QR code indisponível agora.</p>}
          <a href="/operador/whatsapp" className="button-secondary mt-3"><RefreshCw size={14} /> Atualizar</a>
        </section>}
        <section className="detail-card">
          <h2>Últimos avisos de solicitação</h2><p>Enviados automaticamente em até 1 minuto depois que a loja envia a solicitação.</p>
          {(alerts ?? []).length === 0 && <p className="text-xs text-muted">Nenhum aviso ainda.</p>}
          <ol className="timeline">{(alerts ?? []).map((alert) => <li key={alert.id}>
            <strong>{alert.status === "sent" ? "Enviado" : alert.status === "failed" ? "Falhou" : "Na fila"}</strong>
            {alert.last_error_code && <span>Código do erro: {alert.last_error_code}</span>}
            <small>{formatDateTime(alert.sent_at ?? alert.created_at)}</small>
          </li>)}</ol>
        </section>
      </div>

      <section className="detail-card">
        <h2>Números que recebem os avisos</h2>
        <p>Quem recebe no WhatsApp cada nova solicitação (ou reenvio após pedido de informação), com loja, protocolo, valor e link para analisar.</p>
        <form action={saveAlertPhones} className="decision-form">
          <div className="form-field"><label htmlFor="phones">Celulares com DDD (um por linha)</label><textarea id="phones" name="phones" rows={4} defaultValue={phoneList.map((phone) => phone.replace(/^55/, "")).join("\n")} placeholder="11999998888" /></div>
          <button className="button-primary" type="submit">Salvar números</button>
        </form>
        <form action={sendWhatsAppTest} className="mt-3"><button className="button-secondary" type="submit" disabled={state !== "open" || !phoneList.length}><Send size={14} /> Enviar mensagem de teste</button>
          {(state !== "open" || !phoneList.length) && <small className="form-microcopy">{state !== "open" ? "Conecte o número primeiro para enviar o teste." : "Cadastre e salve ao menos um número para enviar o teste."}</small>}</form>
      </section>
    </div>
  </div>;
}
