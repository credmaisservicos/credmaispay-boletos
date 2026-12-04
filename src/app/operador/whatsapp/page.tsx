import Link from "next/link";
import { Send, Smartphone } from "lucide-react";
import { addWhatsAppSender, disconnectWhatsAppSender, makeWhatsAppSenderPrimary, removeWhatsAppSender, saveAlertPhones, sendWhatsAppTest } from "@/app/actions/whatsapp";
import { AutoRefresh } from "@/components/auto-refresh";
import { CountUp } from "@/components/operator/count-up";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { getConnectQr, getConnectionState, getEvolutionApiConfig, getEvolutionConfig, getEvolutionInstanceNumber } from "@/lib/whatsapp/evolution";
import "./whatsapp.css";

const MESSAGES: Record<string, string> = {
  telefones: "Confira os números: use DDD + número (até 10 números, separados por vírgula ou linha).",
  configuracao: "A conexão do WhatsApp ainda não foi configurada no servidor. Fale com o suporte técnico.",
  "sem-telefone": "Cadastre ao menos um número para receber os avisos.",
  envio: "A mensagem de teste não foi enviada. Confira se o WhatsApp está conectado.",
  remetentes: "Não foi possível salvar os remetentes do WhatsApp.",
  limite: "O limite de dois remetentes já foi atingido.",
  criar: "Não foi possível criar outra conexão na Evolution API.",
  instancia: "Este remetente não está disponível para esta ação.",
  desconectar: "Não foi possível desconectar o WhatsApp.",
};

Object.assign(MESSAGES, {
  "confirmar-remocao": "Confirme a remoção definitiva do número.",
  remocao: "Não foi possível excluir a instância no provedor. O cadastro foi preservado.",
  "remocao-registro": "A instância foi excluída no provedor, mas não saiu do cadastro. Atualize a página e acione o suporte técnico.",
});
const STATES: Record<string, string> = { open: "Conectado", connecting: "Aguardando leitura do QR code", close: "Desconectado" };
const ALERT_LABEL: Record<string, string> = { sent: "Enviado", failed: "Falhou" };
type SenderRow = { instance_name: string; priority: number; created_at: string };

function formatSenderNumber(value: string | null) {
  if (!value) return null;
  if (value.startsWith("55") && [12, 13].includes(value.length)) {
    const local = value.slice(4);
    return `+55 (${value.slice(2, 4)}) ${local.length === 9 ? `${local.slice(0, 5)}-${local.slice(5)}` : `${local.slice(0, 4)}-${local.slice(4)}`}`;
  }
  return `+${value}`;
}

/** WhatsApp of the crediário owner: two outbound senders and up to ten separate internal alert recipients. */
export default async function OperatorWhatsAppPage({ searchParams }: { searchParams: Promise<{ erro?: string; salvo?: string; teste?: string; adicionado?: string; desconectado?: string; principal?: string; removido?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const [{ data: phones }, { data: settings }, { data: alerts, error: alertsError }, senderResult, registryResult] = await Promise.all([
    client.rpc("operator_alert_phones"),
    client.from("platform_settings").select("overdue_reminder_days").eq("singleton", true).maybeSingle(),
    client.from("operator_whatsapp_alerts").select("id, status, created_at, sent_at, last_error_code").order("created_at", { ascending: false }).limit(10),
    client.rpc("operator_whatsapp_senders"),
    client.rpc("operator_whatsapp_sender_registry_managed"),
  ]);
  const savedSenders = (senderResult.error ? [] : senderResult.data ?? []) as SenderRow[];
  const useLegacySender = !senderResult.error && !registryResult.error && !savedSenders.length && !registryResult.data;
  const senderNames: string[] = savedSenders.length ? savedSenders.map((sender: SenderRow) => sender.instance_name) : useLegacySender && process.env.EVOLUTION_INSTANCE ? [process.env.EVOLUTION_INSTANCE] : [];
  const senders = await Promise.all(senderNames.map(async (instance, index) => {
    const config = getEvolutionConfig(instance);
    if (!config) return { instance, number: null, priority: index + 1, state: "unreachable", qr: null };
    try {
      const state = await getConnectionState(config);
      const [number, qr] = await Promise.all([
        state === "open" ? getEvolutionInstanceNumber(config).catch(() => null) : Promise.resolve(null),
        state === "open" ? Promise.resolve(null) : getConnectQr(config).catch(() => null),
      ]);
      return { instance, number, priority: savedSenders.find((sender) => sender.instance_name === instance)?.priority ?? index + 1, state, qr };
    } catch { return { instance, number: null, priority: index + 1, state: "unreachable", qr: null }; }
  }));
  const checkedAt = new Date().toISOString();
  const senderUnavailable = Boolean(senderResult.error || registryResult.error) || senders.some((sender) => sender.state === "unreachable");
  const phoneList = String(phones ?? "").split(",").filter(Boolean);
  const list = alerts ?? [];
  const sent = list.filter((alert) => alert.status === "sent").length;
  const failed = list.filter((alert) => alert.status === "failed").length;
  const connected = senders.filter((sender) => sender.state === "open").length;
  const canTest = connected > 0 && phoneList.length > 0;

  return <div className="page-content ob-page">
    <AutoRefresh seconds={senders.some((sender) => sender.state === "connecting" || sender.state === "close") ? 5 : 30} />
    <header className="ob-hello"><div><p>Sistema</p><h1>WhatsApp</h1></div>
      <div className="ob-acts"><Link href="/operador/cobrancas/lembretes" className="ob-btn">Ver lembretes</Link></div></header>
    <p className="ob-quiet">Os números conectados enviam mensagens aos clientes e avisam a equipe quando chega uma solicitação. Os telefones de aviso são gerenciados separadamente.</p>
    {params.salvo && <div className="info-banner" role="status">Números de aviso salvos.</div>}
    {params.teste && <div className="info-banner" role="status">Mensagem de teste aceita pelo provedor. Confira se chegou nos números cadastrados.</div>}
    {params.adicionado && <div className="info-banner" role="status">Remetente adicionado. Leia o QR code para conectar o novo número.</div>}
    {params.desconectado && <div className="info-banner" role="status">WhatsApp desconectado. Leia o QR code para conectá-lo novamente.</div>}
    {params.principal && <div className="info-banner" role="status">Remetente principal atualizado.</div>}
    {params.erro && <div className="form-error" role="alert">{MESSAGES[params.erro] ?? "Não foi possível concluir. Atualize a página e tente novamente."}</div>}

    {params.removido && <div className="info-banner" role="status">Número removido da integração do WhatsApp.</div>}
    <div className="ob-grid wa-grid">
      <section className="ob-card ob-dark wa-status" aria-label="Situação do WhatsApp">
        <div className="ob-head"><h2>Conexão</h2><Smartphone size={18} aria-hidden="true" /></div>
        <p className="wa-state">{connected ? <span className="om-live" aria-hidden="true" /> : <span className="wa-off" aria-hidden="true" />}<strong>{connected ? `${connected} conectado(s)` : senderUnavailable ? "Estado indisponível" : senders.length ? "Nenhum remetente conectado" : "Não configurado"}</strong></p>
        <p className="ob-quiet">Consulta ao provedor em <time dateTime={checkedAt}>{formatDateTime(checkedAt)}</time>.</p>
        <p className="ob-quiet">A contingência entra quando a principal não está conectada ou o provedor rejeita claramente o envio. Timeout não dispara uma segunda mensagem.</p>
        <dl className="wa-facts">
          <div><dt>Telefones de aviso</dt><dd className="ob-big"><CountUp value={phoneList.length} /></dd></div>
          <div><dt>Remetentes de envio</dt><dd className="ob-big"><CountUp value={senders.length} /></dd></div>
          <div><dt>Lembretes a clientes</dt><dd>No vencimento e com {((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} dia(s) de atraso</dd></div>
        </dl>
      </section>
      <section className="ob-card wa-qr">
        <div className="ob-head"><div><h2>Remetentes WhatsApp</h2><p>O principal é tentado primeiro; a contingência fica em espera.</p></div></div>
        {!senders.length && <p className="ob-ghost">{getEvolutionApiConfig() ? "Nenhum remetente cadastrado." : "Configure a Evolution API no servidor antes de conectar números."}</p>}
        <div className="wa-senders">{senders.map((sender) => <article className="wa-sender" key={sender.instance}>
          <div className="ob-head"><div><h3>{sender.priority === 1 ? "Principal" : "Contingência"}</h3><p>{STATES[sender.state] ?? (sender.state === "unreachable" ? "Serviço do WhatsApp indisponível" : "Estado desconhecido")}</p></div></div>
          <p className="wa-sender-number">Número conectado: <strong>{formatSenderNumber(sender.number) ?? "Ainda não identificado"}</strong></p>
          {sender.qr ? <div className="wa-sender-qr">
            {/* eslint-disable-next-line @next/next/no-img-element -- data URL from the Evolution API */}
            <img src={sender.qr} alt={`QR code para conectar o WhatsApp ${sender.priority === 1 ? "principal" : "de contingência"}`} width={220} height={220} />
            <p className="form-microcopy">No celular do número, abra WhatsApp → Aparelhos conectados → Conectar aparelho e leia o QR. O código expira e é renovado automaticamente.</p>
          </div> : null}
          <p className="form-microcopy">{sender.priority === 1 ? "Ao desconectar o principal, os próximos envios dependem de uma contingência conectada." : "Ao tornar este número principal, ele passa a ser a primeira opção de envio."} Uma nova conexão requer a leitura do QR code.</p>
          <div className="inline-actions">
            {savedSenders.some((saved) => saved.instance_name === sender.instance) && <ModalAction label="Remover número" title="Remover número do WhatsApp" subtitle={formatSenderNumber(sender.number) ?? (sender.priority === 1 ? "Remetente principal" : "Remetente de contingência")} triggerClassName="button-secondary" tone="danger">
              <form action={removeWhatsAppSender} className="decision-form"><input type="hidden" name="instance" value={sender.instance} />
                <p>Isso exclui a sessão e a instância no provedor. Para conectar este número novamente, será preciso adicioná-lo e ler um novo QR code.</p>
                <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required />Confirmo a remoção definitiva deste número.</label>
                <PendingSubmit className="button-secondary is-danger" pendingLabel="Removendo…">Confirmar remoção</PendingSubmit>
              </form>
            </ModalAction>}
            {sender.priority === 2 && <form action={makeWhatsAppSenderPrimary}><input type="hidden" name="instance" value={sender.instance} /><PendingSubmit className="button-secondary" pendingLabel="Atualizando…">Tornar principal</PendingSubmit></form>}
            {(sender.state === "open" || sender.state === "connecting") && <form action={disconnectWhatsAppSender}><input type="hidden" name="instance" value={sender.instance} /><PendingSubmit className="button-secondary" pendingLabel="Desconectando…">Desconectar</PendingSubmit></form>}
          </div>
        </article>)}</div>
        {senders.length < 2 && getEvolutionApiConfig() && <form action={addWhatsAppSender} className="wa-add-sender"><PendingSubmit className="button-primary" pendingLabel="Criando conexão…">Adicionar outro número</PendingSubmit></form>}
      </section>
      <section className="ob-card wa-phones">
        <div className="ob-head"><div><h2>Números que recebem os avisos</h2><p>Até 10 celulares recebem aviso de novas solicitações e reenvios para análise.</p></div></div>
        <form action={saveAlertPhones} className="decision-form">
          <div className="form-field"><label htmlFor="phones">Celulares com DDD (um por linha)</label><textarea id="phones" name="phones" rows={4} defaultValue={phoneList.map((phone) => phone.replace(/^55/, "")).join("\n")} placeholder="11999998888" inputMode="tel" /></div>
          <PendingSubmit className="button-primary" pendingLabel="Salvando…">Salvar números</PendingSubmit>
        </form>
        <form action={sendWhatsAppTest} className="wa-test"><PendingSubmit className="button-secondary" pendingLabel="Enviando…" disabled={!canTest}><Send size={14} aria-hidden="true" /> Enviar mensagem de teste</PendingSubmit>
          {!canTest && <small className="form-microcopy">{!connected ? "Conecte um remetente primeiro para enviar o teste." : "Cadastre e salve ao menos um número para enviar o teste."}</small>}</form>
      </section>
      <section className="ob-card wa-history">
        <div className="ob-head"><div><h2>Avisos de solicitação</h2><p>Saem em até 1 minuto depois que a loja envia a solicitação.</p></div></div>
        {alertsError ? <p role="alert">O histórico de avisos está indisponível.</p> : <p className="ob-quiet">Últimos 10 avisos · {sent} enviados · {failed} falharam · {list.length - sent - failed} na fila</p>}
        {!alertsError && (list.length === 0 ? <p className="ob-ghost">Nenhum aviso ainda. Quando uma loja enviar uma solicitação, o aviso aparece aqui.</p>
          : <ol className="timeline">{list.map((alert) => <li key={alert.id}>
            <strong>{ALERT_LABEL[alert.status] ?? "Na fila"}</strong>
            {alert.last_error_code && <span>Código do erro: {alert.last_error_code}</span>}
            <small>{formatDateTime(alert.sent_at ?? alert.created_at)}</small>
          </li>)}</ol>)}
      </section>
    </div>
  </div>;
}
