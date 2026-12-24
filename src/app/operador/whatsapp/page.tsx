import Link from "next/link";
import Image from "next/image";
import {
  addWhatsAppSender,
  disconnectWhatsAppSender,
  makeWhatsAppSenderPrimary,
  removeWhatsAppSender,
  saveAlertPhones,
  sendWhatsAppTest,
} from "@/app/actions/whatsapp";
import { Send } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { ModalAction } from "@/components/modal-action";
import { PendingSubmit } from "@/components/pending-submit";
import {
  AdminAlert,
  AdminBadge,
  AdminHeading,
  AdminMetric,
  AdminMetrics,
  AdminPanel,
  AdminScreen,
  AdminTable,
} from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import {
  getConnectQr,
  getConnectionState,
  getEvolutionApiConfig,
  getEvolutionConfig,
  getEvolutionInstanceNumber,
} from "@/lib/whatsapp/evolution";
import "./operator-whatsapp.css";

const STATES: Record<string, string> = { open: "Conectado", connecting: "Aguardando leitura do QR code", close: "Desconectado" };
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
export default async function OperatorWhatsAppPage({
  searchParams,
}: {
  searchParams: Promise<{
    erro?: string;
    salvo?: string;
    teste?: string;
    adicionado?: string;
    desconectado?: string;
    principal?: string;
    removido?: string;
  }>;
}) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const [{ data: phones }, { data: alerts }, senderResult, registryResult] = await Promise.all([
    client.rpc("operator_alert_phones"),
    client
      .from("operator_whatsapp_alerts")
      .select("id, status, created_at, sent_at, last_error_code")
      .order("created_at", { ascending: false })
      .limit(10),
    client.rpc("operator_whatsapp_senders"),
    client.rpc("operator_whatsapp_sender_registry_managed"),
  ]);
  const savedSenders = (senderResult.error ? [] : (senderResult.data ?? [])) as SenderRow[];
  const useLegacySender = !senderResult.error && !registryResult.error && !savedSenders.length && !registryResult.data;
  const senderNames: string[] = savedSenders.length
    ? savedSenders.map((sender: SenderRow) => sender.instance_name)
    : useLegacySender && process.env.EVOLUTION_INSTANCE
      ? [process.env.EVOLUTION_INSTANCE]
      : [];
  const senders = await Promise.all(
    senderNames.map(async (instance, index) => {
      const config = getEvolutionConfig(instance);
      if (!config) return { instance, number: null, priority: index + 1, state: "unreachable", qr: null };
      try {
        const state = await getConnectionState(config);
        const [number, qr] = await Promise.all([
          state === "open" ? getEvolutionInstanceNumber(config).catch(() => null) : Promise.resolve(null),
          state === "open" ? Promise.resolve(null) : getConnectQr(config).catch(() => null),
        ]);
        return {
          instance,
          number,
          priority: savedSenders.find((sender) => sender.instance_name === instance)?.priority ?? index + 1,
          state,
          qr,
        };
      } catch {
        return { instance, number: null, priority: index + 1, state: "unreachable", qr: null };
      }
    }),
  );
  const phoneList = String(phones ?? "")
    .split(",")
    .filter(Boolean);
  const list = alerts ?? [];
  const sent = list.filter((alert) => alert.status === "sent").length;
  const failed = list.filter((alert) => alert.status === "failed").length;
  const connected = senders.filter((sender) => sender.state === "open").length;
  const senderUnavailable = Boolean(senderResult.error || registryResult.error) || senders.some((sender) => sender.state === "unreachable");
  const canTest = connected > 0 && phoneList.length > 0;
  const checkedAt = new Date().toISOString();

  return (
    <AdminScreen>
      <AutoRefresh seconds={senders.some((sender) => sender.state === "connecting" || sender.state === "close") ? 5 : 30} />
      <AdminHeading
        title="WhatsApp"
        description="Conexões de envio, avisos internos e mensagens recentes."
        actions={
          <Link className="btn" href="/operador/cobrancas/lembretes">
            Configurar lembretes
          </Link>
        }
      />
      <div aria-live="polite">
        {params.salvo && <AdminAlert tone="success">Números de aviso salvos.</AdminAlert>}
        {params.teste && <AdminAlert tone="success">Teste aceito pelo provedor. Confira se chegou aos números cadastrados.</AdminAlert>}
        {params.adicionado && <AdminAlert tone="info">Remetente adicionado. Leia o QR code para conectar o novo número.</AdminAlert>}
        {params.desconectado && <AdminAlert tone="info">WhatsApp desconectado. Leia o QR code para conectar novamente.</AdminAlert>}
        {params.principal && <AdminAlert tone="success">Remetente principal atualizado.</AdminAlert>}
        {params.removido && <AdminAlert tone="info">Número removido da integração.</AdminAlert>}
        {params.erro && <AdminAlert tone="danger">Não foi possível concluir. Atualize a página e tente novamente.</AdminAlert>}
      </div>
      <AdminMetrics>
        <AdminMetric label="Conexões ativas" value={`${connected} de ${senders.length}`} hint="Remetentes configurados" />
        <AdminMetric label="Números da equipe" value={phoneList.length} hint="Recebem avisos" />
        <AdminMetric label="Avisos enviados" value={sent} hint="Nas últimas 10 solicitações" />
        <AdminMetric label="Falhas recentes" value={failed} hint="Nas últimas 10 solicitações" tone={failed ? "attn" : undefined} />
      </AdminMetrics>
      <AdminPanel
        title="Conexões de envio"
        description="O remetente principal é tentado primeiro; a contingência assume quando necessário."
      >
        <p className="owa-provider-state">
          <AdminBadge tone={connected ? "success" : senderUnavailable ? "warning" : "neutral"}>
            {connected
              ? `${connected} conectado(s)`
              : senderUnavailable
                ? "Estado indisponível"
                : senders.length
                  ? "Desconectado"
                  : "Não configurado"}
          </AdminBadge>
          <span>
            Consultado em <time dateTime={checkedAt}>{formatDateTime(checkedAt)}</time>.
          </span>
        </p>
        {!senders.length && (
          <div className="owa-empty">
            {getEvolutionApiConfig()
              ? "Nenhum remetente cadastrado."
              : "A Evolution API precisa ser configurada no servidor antes de conectar números."}
          </div>
        )}
        {senders.map((sender) => (
          <article className="task-row" key={sender.instance}>
            <span className="task-body">
              <strong className="task-title">{formatSenderNumber(sender.number) ?? "Número ainda não identificado"}</strong>
              <span className="task-sub">{sender.priority === 1 ? "Principal" : "Contingência"}</span>
              {sender.qr ? (
                <span className="owa-qr">
                  <Image
                    src={sender.qr}
                    alt={`QR code para conectar o WhatsApp ${sender.priority === 1 ? "principal" : "de contingência"}`}
                    width={220}
                    height={220}
                    unoptimized
                  />
                  <small>Leia no celular em WhatsApp → Aparelhos conectados → Conectar aparelho.</small>
                </span>
              ) : null}
            </span>
            <AdminBadge tone={sender.state === "open" ? "success" : sender.state === "unreachable" ? "danger" : "warning"}>
              {STATES[sender.state] ?? "Indisponível"}
            </AdminBadge>
            <span className="row-actions">
              {sender.priority === 2 && (
                <form action={makeWhatsAppSenderPrimary}>
                  <input type="hidden" name="instance" value={sender.instance} />
                  <PendingSubmit className="btn btn-sm">Tornar principal</PendingSubmit>
                </form>
              )}
              {(sender.state === "open" || sender.state === "connecting") && (
                <details>
                  <summary className="btn btn-sm">Desconectar</summary>
                  <form action={disconnectWhatsAppSender} className="a2-pad">
                    <input type="hidden" name="instance" value={sender.instance} />
                    <p>O login usa este WhatsApp para a verificação em duas etapas.</p>
                    <label>
                      <input type="checkbox" name="confirm" value="yes" required /> Confirmo desconectar o canal.
                    </label>
                    <PendingSubmit className="btn btn-sm">Confirmar</PendingSubmit>
                  </form>
                </details>
              )}
              {savedSenders.some((saved) => saved.instance_name === sender.instance) && (
                <ModalAction
                  label="Remover número"
                  title="Remover número do WhatsApp"
                  subtitle={formatSenderNumber(sender.number) ?? "Remetente"}
                  triggerClassName="btn btn-sm"
                >
                  <form action={removeWhatsAppSender}>
                    <input type="hidden" name="instance" value={sender.instance} />
                    <label>
                      <input type="checkbox" name="confirm" value="yes" required /> Confirmo a remoção definitiva.
                    </label>
                    <PendingSubmit className="btn btn-sm">Confirmar remoção</PendingSubmit>
                  </form>
                </ModalAction>
              )}
            </span>
          </article>
        ))}
        {senders.length < 2 && getEvolutionApiConfig() && (
          <form action={addWhatsAppSender}>
            <PendingSubmit className="btn btn-sm">Adicionar outro número</PendingSubmit>
          </form>
        )}
      </AdminPanel>
      <div className="grid-main-side">
        <AdminPanel title="Avisos para a equipe" description="Até 10 celulares recebem avisos internos.">
          <form action={saveAlertPhones} className="owa-phone-form">
            <label htmlFor="phones">
              Números com DDD, um por linha
              <textarea
                id="phones"
                name="phones"
                rows={5}
                defaultValue={phoneList.map((phone) => phone.replace(/^55/, "")).join("\n")}
                placeholder="11999998888"
                inputMode="tel"
              />
            </label>
            <PendingSubmit className="btn btn-primary">Salvar números</PendingSubmit>
          </form>
          <form action={sendWhatsAppTest}>
            <PendingSubmit className="btn btn-sm" disabled={!canTest}>
              <Send size={14} aria-hidden="true" /> Enviar teste
            </PendingSubmit>
            {!canTest && <small>{!connected ? "Conecte um remetente para testar." : "Salve ao menos um número para testar."}</small>}
          </form>
        </AdminPanel>
        <AdminPanel title="Avisos de solicitação">
          <AdminTable label="Avisos recentes">
            <thead>
              <tr>
                <th>Situação</th>
                <th>Data</th>
                <th>Detalhe</th>
              </tr>
            </thead>
            <tbody>
              {list.map((alert) => (
                <tr key={alert.id}>
                  <td>
                    <AdminBadge tone={alert.status === "sent" ? "success" : alert.status === "failed" ? "danger" : "neutral"}>
                      {alert.status === "sent" ? "Enviado" : alert.status === "failed" ? "Falhou" : "Na fila"}
                    </AdminBadge>
                  </td>
                  <td>{formatDateTime(alert.sent_at ?? alert.created_at)}</td>
                  <td>{alert.last_error_code ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </AdminTable>
        </AdminPanel>
      </div>
    </AdminScreen>
  );
}
