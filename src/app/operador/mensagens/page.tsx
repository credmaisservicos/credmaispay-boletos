import Link from "next/link";
import { Mail, MessageCircle } from "lucide-react";
import { AdminAlert, AdminBadge, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminMessageEditor } from "@/components/operator/admin-message-editor";
import { requireOperatorPermission } from "@/lib/operator/context";
import { DEFAULT_MESSAGES, MESSAGE_KEYS, type MessageKey } from "@/lib/messages/templates";
import { formatDateTime } from "@/lib/ui/labels";
import { SettingsScreenHead } from "@/components/op/settings-proto";

const MOMENTS = [
  ["Boas-vindas com o carnê", "welcome"],
  ["Lembrete de vencimento", "reminder"],
  ["1º lembrete de atraso", "overdue"],
  ["2º lembrete de atraso", "overdue_2"],
  ["A partir do 3º lembrete de atraso", "overdue_3"],
  ["Pagamento confirmado", "paid"],
] as const;

export default async function MessageTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string; texto?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([
    client.from("message_templates").select("key, subject, body, updated_at"),
    searchParams,
  ]);
  const saved = new Map(((data ?? []) as { key: MessageKey; subject: string | null; body: string; updated_at: string }[]).map((row) => [row.key, row]));
  const isKey = (value: unknown): value is MessageKey => MESSAGE_KEYS.some((item) => item.key === value);
  const selectedKey = isKey(params.texto) ? params.texto : isKey(params.salvo) ? params.salvo : MESSAGE_KEYS[0].key;
  const selected = MESSAGE_KEYS.find((item) => item.key === selectedKey)!;
  const custom = saved.get(selectedKey);
  const template = custom ?? { ...DEFAULT_MESSAGES[selectedKey], updated_at: null };

  return <AdminScreen>
    <SettingsScreenHead title="Mensagens automáticas" description="Os textos que o sistema manda sozinho. Variáveis como {{nome}} e {{valor}} são trocadas na hora do envio." />
    {params.salvo && <AdminAlert tone="success">Modelo salvo. Vale para os próximos envios.</AdminAlert>}
    {params.erro && <AdminAlert tone="danger">{params.erro === "dados" ? "Confira o assunto e o texto: eles precisam respeitar os limites indicados no formulário." : "Não foi possível salvar o modelo. Atualize a página e tente novamente."}</AdminAlert>}
    {error && <AdminAlert tone="danger">Não foi possível carregar os modelos salvos.</AdminAlert>}

    <AdminPanel className="card" title="Escolha uma mensagem" description={`${saved.size} de ${MESSAGE_KEYS.length} textos personalizados`}>
      <nav className="a2-message-moments" aria-label="Momento da jornada do cliente">
        {MOMENTS.map(([moment, suffix]) => <section key={suffix}>
          <h3>{moment}</h3>
          <div>{(["email", "whatsapp"] as const).map((channel) => {
            const key = `${channel}_${suffix}` as MessageKey;
            const isCustom = saved.has(key);
            return <Link key={channel} href={`/operador/mensagens?texto=${key}`} aria-current={selectedKey === key ? "page" : undefined}>
              {channel === "email" ? <Mail size={14} aria-hidden="true" /> : <MessageCircle size={14} aria-hidden="true" />}
              {channel === "email" ? "E-mail" : "WhatsApp"}
              {isCustom && <AdminBadge tone="success">Personalizada</AdminBadge>}
            </Link>;
          })}</div>
        </section>)}
      </nav>
    </AdminPanel>

    <AdminPanel className="card" title={selected.label} description={custom ? `Texto personalizado · salvo em ${formatDateTime(custom.updated_at)}` : "Texto padrão do sistema. Salvar cria uma versão personalizada."}>
      <AdminMessageEditor key={selectedKey} messageKey={selectedKey} channel={selected.channel} hint={selected.hint} subject={template.subject} body={template.body} custom={Boolean(custom)} />
    </AdminPanel>
  </AdminScreen>;
}
