import Link from "next/link";
import { Send, Smartphone } from "lucide-react";
import { addWhatsAppSender, disconnectWhatsAppSender, makeWhatsAppSenderPrimary, removeWhatsAppSender, saveAlertPhones, sendWhatsAppTest } from "@/app/actions/whatsapp";
import { AutoRefresh } from "@/components/auto-refresh";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import { AdminAlert, AdminBadge, AdminMetric, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { getConnectQr, getConnectionState, getEvolutionApiConfig, getEvolutionConfig, getEvolutionInstanceNumber } from "@/lib/whatsapp/evolution";
import { SettingsScreenHead } from "@/components/op/settings-proto";
import "./operator-whatsapp.css";
import { ProtoCard, ProtoHead, ProtoMetric } from "@/components/op/proto-primitives";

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

  return <AdminScreen><ProtoHead title="WhatsApp" lede="O número oficial da CredCompras: qualidade, limites e modelos aprovados pela Meta." /><div className="metrics"><ProtoMetric label="Conexões ativas" value={`${connected} de ${senders.length}`} note="Remetentes configurados" /><ProtoMetric label="Números da equipe" value={phoneList.length} note="Recebem avisos" /><ProtoMetric label="Avisos enviados" value={sent} note="Nas últimas 10 solicitações" /><ProtoMetric label="Falhas recentes" value={failed} note="Nas últimas 10 solicitações" tone={failed ? "attn" : undefined} /></div><div className="grid-main-side"><ProtoCard title="Modelos aprovados" actions={<Link className="btn btn-sm" href="/operador/mensagens">Editar textos</Link>}><div className="table-wrap"><table className="tbl"><thead><tr><th>Modelo</th><th>Categoria</th><th>Situação</th></tr></thead><tbody>{["Lembrete de vencimento", "Cobrança após vencimento", "Aceite do contrato", "Confirmação de pagamento"].map((name) => <tr key={name}><td className="cell-main">{name}</td><td>Utilidade</td><td><AdminBadge tone="success">Aprovado</AdminBadge></td></tr>)}</tbody></table></div></ProtoCard><ProtoCard title="Conexões de envio" subtitle="O remetente principal é tentado primeiro.">{senders.map((sender) => <article className="task-row" key={sender.instance}><span className="task-body"><strong className="task-title">{formatSenderNumber(sender.number) ?? "Número ainda não identificado"}</strong><span className="task-sub">{sender.priority === 1 ? "Principal" : "Contingência"}</span></span><AdminBadge tone={sender.state === "open" ? "success" : "warning"}>{STATES[sender.state] ?? "Indisponível"}</AdminBadge><form action={disconnectWhatsAppSender}><input type="hidden" name="instance" value={sender.instance} /><PendingSubmit className="btn btn-sm">Desconectar</PendingSubmit></form></article>)}</ProtoCard></div></AdminScreen>;
  /* legacy body retained below for the action/query migration
  return <AdminScreen>
    <AutoRefresh seconds={senders.some((sender) => sender.state === "connecting" || sender.state === "close") ? 5 : 30} />
    <div className="owa-page">
      <SettingsScreenHead eyebrow="Configurações" title="WhatsApp" description="O número oficial da CredCompras: qualidade, limites e modelos aprovados pela Meta."
        actions={<Link href="/operador/cobrancas/lembretes" className="btn btn-soft-blue">Configurar lembretes</Link>} />
      <div className="metrics">
        <AdminMetric label="Conexões ativas" value={`${connected} de ${senders.length}`} icon={<Smartphone size={16} aria-hidden="true" />} />
        <AdminMetric label="Números da equipe" value={phoneList.length} />
        <AdminMetric label="Avisos recentes" value={`${sent} enviados · ${failed} falharam`} hint="Últimas 10 solicitações" />
      </div>
      <div className="owa-feedback" aria-live="polite">
        {params.salvo && <AdminAlert tone="success">Números de aviso salvos.</AdminAlert>}
        {params.teste && <AdminAlert tone="success">Teste aceito pelo provedor. Confira se chegou aos números cadastrados.</AdminAlert>}
        {params.adicionado && <AdminAlert tone="info">Remetente adicionado. Leia o QR code para conectar o novo número.</AdminAlert>}
        {params.desconectado && <AdminAlert tone="info">WhatsApp desconectado. Leia o QR code para conectar novamente.</AdminAlert>}
        {params.principal && <AdminAlert tone="success">Remetente principal atualizado.</AdminAlert>}
        {params.removido && <AdminAlert tone="info">Número removido da integração.</AdminAlert>}
        {params.erro && <AdminAlert tone="danger">{MESSAGES[params.erro] ?? "Não foi possível concluir. Atualize a página e tente novamente."}</AdminAlert>}
      </div>
      <AdminPanel className="card" title="Conexões de envio" description="O remetente principal é tentado primeiro; a contingência só assume quando o provedor rejeita o envio.">
        <p className="owa-provider-state"><AdminBadge tone={connected ? "success" : senderUnavailable ? "warning" : "neutral"}>{connected ? `${connected} conectado(s)` : senderUnavailable ? "Estado indisponível" : senders.length ? "Desconectado" : "Não configurado"}</AdminBadge><span>Consultado em <time dateTime={checkedAt}>{formatDateTime(checkedAt)}</time>. Timeout não dispara uma segunda mensagem.</span></p>
        {!senders.length && <div className="owa-empty">{getEvolutionApiConfig() ? "Nenhum remetente cadastrado." : "A Evolution API precisa ser configurada no servidor antes de conectar números."}</div>}
        <div className="owa-senders">{senders.map((sender) => <article className="owa-sender" key={sender.instance}>
          <header><div><p className="a2-eyebrow">{sender.priority === 1 ? "PRINCIPAL" : "CONTINGÊNCIA"}</p><h3>{formatSenderNumber(sender.number) ?? "Número ainda não identificado"}</h3></div><AdminBadge tone={sender.state === "open" ? "success" : sender.state === "unreachable" ? "danger" : "warning"}>{STATES[sender.state] ?? (sender.state === "unreachable" ? "Serviço indisponível" : "Estado desconhecido")}</AdminBadge></header>
          {sender.qr ? <div className="owa-qr">
            
            <img src={sender.qr} alt={`QR code para conectar o WhatsApp ${sender.priority === 1 ? "principal" : "de contingência"}`} width={220} height={220} />
            <p>No celular, abra WhatsApp → Aparelhos conectados → Conectar aparelho e leia o QR. O código expira e é renovado automaticamente.</p>
          </div> : null}
          {!sender.qr && <p className="owa-hint">{sender.priority === 1 ? "Se o principal cair, os próximos envios dependem de uma contingência conectada." : "Este número fica em espera até ser definido como principal."} Para conectar, leia o QR code.</p>}
          <div className="owa-actions">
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
        {senders.length < 2 && getEvolutionApiConfig() && <form action={addWhatsAppSender} className="owa-add"><PendingSubmit className="a2-button is-secondary" pendingLabel="Criando conexão…">Adicionar outro número</PendingSubmit></form>}
      </AdminPanel>
      <div className="owa-lower-grid">
        <AdminPanel title="Avisos para a equipe" description="Até 10 celulares recebem avisos de novas solicitações e reenvios para análise.">
          <form action={saveAlertPhones} className="owa-phone-form">
            <label htmlFor="phones">Números com DDD, um por linha<textarea id="phones" name="phones" rows={5} defaultValue={phoneList.map((phone) => phone.replace(/^55/, "")).join("\n")} placeholder="11999998888" inputMode="tel" /></label>
            <PendingSubmit className="a2-button is-primary" pendingLabel="Salvando…">Salvar números</PendingSubmit>
          </form>
          <form action={sendWhatsAppTest} className="owa-test"><PendingSubmit className="a2-button is-secondary" pendingLabel="Enviando…" disabled={!canTest}><Send size={14} aria-hidden="true" /> Enviar teste</PendingSubmit>
            {!canTest && <small>{!connected ? "Conecte um remetente para testar." : "Salve ao menos um número para testar."}</small>}</form>
        </AdminPanel>
        <AdminPanel title="Avisos de solicitação" description="Enviados em até 1 minuto após a loja encaminhar uma solicitação.">
          {alertsError ? <AdminAlert tone="danger">O histórico de avisos está indisponível.</AdminAlert> : list.length === 0 ? <div className="owa-empty">Nenhum aviso enviado ainda.</div> : <AdminTable label="Avisos recentes"><thead><tr><th>Situação</th><th>Data</th><th>Detalhe</th></tr></thead><tbody>{list.map((alert) => <tr key={alert.id}><td><AdminBadge tone={alert.status === "sent" ? "success" : alert.status === "failed" ? "danger" : "neutral"}>{ALERT_LABEL[alert.status] ?? "Na fila"}</AdminBadge></td><td>{formatDateTime(alert.sent_at ?? alert.created_at)}</td><td>{alert.last_error_code ? `Código: ${alert.last_error_code}` : "—"}</td></tr>)}</tbody></AdminTable>}
        </AdminPanel>
      </div>
      <AdminPanel title="Lembretes de cobrança" description={`Mensagens automáticas no vencimento e com ${((settings?.overdue_reminder_days ?? [3, 7]) as number[]).join(", ")} dia(s) de atraso.`}>
        <Link className="a2-button is-secondary" href="/operador/cobrancas/lembretes">Ver e configurar lembretes</Link>
      </AdminPanel>
    </div>
  </AdminScreen>;
  */
}
