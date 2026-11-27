import Link from "next/link";
import { OperatorRelatedNav } from "@/components/operator/related-nav";
import { MessageCircle, Mail } from "lucide-react";
import { ErrorNote } from "@/components/ui";
import { CountUp } from "@/components/operator/count-up";
import { DEFAULT_MESSAGES, MESSAGE_KEYS, type MessageKey } from "@/lib/messages/templates";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";
import { MessageEditor } from "./message-editor";
import "./mensagens.css";

const MOMENTS = [["Boas-vindas com o carnê", "welcome"], ["Lembrete de vencimento", "reminder"], ["1º lembrete de atraso", "overdue"], ["2º lembrete de atraso", "overdue_2"], ["A partir do 3º lembrete de atraso", "overdue_3"], ["Pagamento confirmado", "paid"]] as const;

/** Admin edits the reminder texts sent to customers. Saved texts replace the defaults key by key. */
export default async function MessageTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string; texto?: string }> }) {
  const { client, membership } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([client.from("message_templates").select("key, subject, body, updated_at"), searchParams]);
  const saved = new Map(((data ?? []) as { key: MessageKey; subject: string | null; body: string; updated_at: string }[]).map((row) => [row.key, row]));
  const isKey = (value: unknown): value is MessageKey => MESSAGE_KEYS.some((item) => item.key === value);
  const selectedKey = isKey(params.texto) ? params.texto : isKey(params.salvo) ? params.salvo : MESSAGE_KEYS[0].key;
  const selected = MESSAGE_KEYS.find((item) => item.key === selectedKey)!;
  const custom = saved.get(selectedKey);
  const template = custom ?? { ...DEFAULT_MESSAGES[selectedKey], updated_at: null };

  return <div className="page-content ob-page">
    <header className="ob-hello"><div><p>Sistema</p><h1>Mensagens automáticas</h1></div></header>
    <OperatorRelatedNav current="mensagens" role={membership.operator_role} />
    <p className="ob-quiet">Edite as mensagens automáticas por e-mail e WhatsApp. Se o modelo omitir dados essenciais, o sistema acrescenta os valores, os links disponíveis e o protocolo da compra conforme o tipo de mensagem.</p>
    {params.salvo && <div className="info-banner" role="status">Modelo salvo. Vale para os próximos envios.</div>}
    {params.erro && <div className="form-error" role="alert">{params.erro === "dados" ? "O texto precisa ter de 20 a 4000 caracteres, e o assunto do e-mail de 3 a 200." : "Não foi possível salvar o modelo. Atualize a página e tente de novo."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar os modelos salvos.</ErrorNote>}
    <div className="msg-layout">
      <nav className="ob-card msg-nav" aria-label="Momentos da jornada do cliente">
        <div className="msg-count"><strong className="ob-big"><CountUp value={saved.size} /> <span className="ob-label">de {MESSAGE_KEYS.length}</span></strong><small>textos personalizados</small></div>
        <ul className="msg-moments">{MOMENTS.map(([moment, suffix]) => <li key={suffix}><strong>{moment}</strong>
          <div className="ob-chips">{(["email", "whatsapp"] as const).map((channel) => { const key = `${channel}_${suffix}` as MessageKey; return <Link key={channel} href={`/operador/mensagens?texto=${key}`} scroll={false} className={`ob-chip${saved.has(key) ? " is-custom" : ""}`} aria-current={selectedKey === key ? "true" : undefined} aria-label={`${channel === "email" ? "E-mail" : "WhatsApp"}: ${moment}${saved.has(key) ? ", texto próprio" : ", texto padrão"}`}>{channel === "email" ? <Mail size={13} aria-hidden="true" /> : <MessageCircle size={13} aria-hidden="true" />}{channel === "email" ? "E-mail" : "WhatsApp"}</Link>; })}</div></li>)}</ul>
        <p className="ob-quiet">O ponto no botão marca texto próprio.</p>
      </nav>
      <section className="ob-card ob-dark task-workspace" aria-labelledby="msg-title">
        <div className="ob-head msg-head"><div><h2 id="msg-title">{selected.label}</h2><p>{custom ? `Texto próprio · salvo em ${formatDateTime(custom.updated_at)}` : "Texto padrão do sistema. Ao salvar, ele vira texto próprio."}</p></div></div>
        <MessageEditor key={selectedKey} messageKey={selectedKey} channel={selected.channel} hint={selected.hint} subject={template.subject} body={template.body} custom={Boolean(custom)} />
      </section>
    </div>
  </div>;
}
