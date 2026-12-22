import Link from "next/link";
import { AdminAlert, AdminBadge, AdminScreen } from "@/components/operator/admin-ui";
import { AdminMessageEditor } from "@/components/operator/admin-message-editor";
import { ProtoCard, ProtoHead } from "@/components/op/proto-primitives";
import { requireOperatorPermission } from "@/lib/operator/context";
import { DEFAULT_MESSAGES, MESSAGE_KEYS, type MessageKey } from "@/lib/messages/templates";
import { formatDateTime } from "@/lib/ui/labels";

export default async function MessageTemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ salvo?: string; erro?: string; texto?: string }>;
}) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([
    client.from("message_templates").select("key, subject, body, updated_at"),
    searchParams,
  ]);
  const saved = new Map(
    ((data ?? []) as { key: MessageKey; subject: string | null; body: string; updated_at: string }[]).map((row) => [row.key, row]),
  );
  const isKey = (value: unknown): value is MessageKey => MESSAGE_KEYS.some((item) => item.key === value);
  const selectedKey = isKey(params.texto) ? params.texto : isKey(params.salvo) ? params.salvo : MESSAGE_KEYS[0].key;
  const selected = MESSAGE_KEYS.find((item) => item.key === selectedKey)!;
  const custom = saved.get(selectedKey);
  const template = custom ?? { ...DEFAULT_MESSAGES[selectedKey], updated_at: null };
  return (
    <AdminScreen>
      <ProtoHead
        title="Mensagens automáticas"
        lede="Os textos que o sistema manda sozinho. Variáveis como {{nome}} e {{valor}} são trocadas na hora do envio."
        actions={
          <Link className="btn btn-primary" href="/operador/mensagens?texto=whatsapp_welcome">
            Nova mensagem
          </Link>
        }
      />
      {params.salvo && <AdminAlert tone="success">Modelo salvo. Vale para os próximos envios.</AdminAlert>}
      {params.erro && <AdminAlert tone="danger">Não foi possível salvar o modelo. Atualize a página e tente novamente.</AdminAlert>}
      {error && <AdminAlert tone="danger">Não foi possível carregar os modelos salvos.</AdminAlert>}
      <ProtoCard>
        <div className="table-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>Mensagem</th>
                <th>Canal</th>
                <th>Ação</th>
              </tr>
            </thead>
            <tbody>
              {MESSAGE_KEYS.map((item) => (
                <tr key={item.key}>
                  <td className="cell-main">
                    {item.label}
                    <div className="cell-sub">{saved.get(item.key)?.body ?? DEFAULT_MESSAGES[item.key].body}</div>
                  </td>
                  <td>
                    <AdminBadge tone="success">{item.channel === "email" ? "E-mail" : "WhatsApp"}</AdminBadge>
                  </td>
                  <td>
                    <Link className="btn btn-sm btn-primary" href={`/operador/mensagens?texto=${item.key}`}>
                      Editar
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ProtoCard>
      <ProtoCard
        title={selected.label}
        subtitle={
          custom
            ? `Texto personalizado · salvo em ${formatDateTime(custom.updated_at)}`
            : "Texto padrão do sistema. Salvar cria uma versão personalizada."
        }
      >
        <AdminMessageEditor
          key={selectedKey}
          messageKey={selectedKey}
          channel={selected.channel}
          hint={selected.hint}
          subject={template.subject}
          body={template.body}
          custom={Boolean(custom)}
        />
      </ProtoCard>
    </AdminScreen>
  );
}
