import { Mail, MessageCircle, RotateCcw, Save } from "lucide-react";
import { saveMessageTemplate } from "@/app/actions/operations";
import { ErrorNote } from "@/components/ui";
import { DEFAULT_MESSAGES, MESSAGE_KEYS, MESSAGE_PLACEHOLDERS, renderMessage, sampleValues, type MessageKey } from "@/lib/messages/templates";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatDateTime } from "@/lib/ui/labels";

/** Admin edits the reminder texts sent to customers. Saved texts replace the defaults key by key. */
export default async function MessageTemplatesPage({ searchParams }: { searchParams: Promise<{ salvo?: string; erro?: string }> }) {
  const { client } = await requireOperatorPermission("admin");
  const [{ data, error }, params] = await Promise.all([client.from("message_templates").select("key, subject, body, updated_at"), searchParams]);
  const saved = new Map(((data ?? []) as { key: MessageKey; subject: string | null; body: string; updated_at: string }[]).map((row) => [row.key, row]));
  const sample = sampleValues();

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Mensagens automáticas</h1><p>Textos dos lembretes automáticos de boleto por e-mail e WhatsApp. O botão “Abrir boleto” é acrescentado ao e-mail automaticamente. Linhas com um campo vazio (ex.: sem linha digitável) não são enviadas.</p></div></div>
    {params.salvo && <div className="info-banner" role="status">Modelo salvo. Vale para os próximos envios.</div>}
    {params.erro && <div className="form-error mb-4" role="alert">{params.erro === "dados" ? "O texto precisa ter de 20 a 4000 caracteres, e o assunto do e-mail de 3 a 200." : "Não foi possível salvar o modelo."}</div>}
    {error && <ErrorNote retry>Não foi possível carregar os modelos salvos.</ErrorNote>}
    <p className="form-microcopy mb-3">Campos: {MESSAGE_PLACEHOLDERS.map((item) => `${item.key} (${item.label})`).join(" · ")}.</p>
    {MESSAGE_KEYS.map(({ key, channel, label, hint }) => {
      const custom = saved.get(key);
      const template = custom ?? { ...DEFAULT_MESSAGES[key], updated_at: null };
      return <details key={key} id={key} className="detail-card message-template">
        <summary className="cursor-pointer disclosure-button"><h2 className="inline">{channel === "email" ? <Mail size={15} className="mr-2 inline" aria-hidden /> : <MessageCircle size={15} className="mr-2 inline" aria-hidden />}{label}</h2><small>{custom ? `Texto próprio · ${formatDateTime(custom.updated_at)}` : "Texto padrão"}</small></summary>
        <p className="form-microcopy">{hint}</p>
        <div className="detail-main !gap-3">
          <form action={saveMessageTemplate} className="decision-form">
            <input type="hidden" name="key" value={key} />
            {channel === "email" && <div className="form-field"><label htmlFor={`${key}-subject`}>Assunto</label><input id={`${key}-subject`} name="subject" defaultValue={template.subject ?? ""} minLength={3} maxLength={200} required /></div>}
            <div className="form-field"><label htmlFor={`${key}-body`}>Texto</label><textarea id={`${key}-body`} name="body" rows={12} defaultValue={template.body} minLength={20} maxLength={4000} required /></div>
            <div className="inline-actions"><button className="button-primary" type="submit"><Save size={14} /> Salvar</button>
              {custom && <button className="button-secondary" type="submit" name="reset" value="1" formNoValidate><RotateCcw size={14} /> Voltar ao padrão</button>}</div>
          </form>
          <div><p className="form-microcopy !mt-0">Prévia com dados de exemplo (texto salvo)</p>
            {channel === "email" && template.subject && <p className="text-[12px] font-semibold">{renderMessage(template.subject, sample)}</p>}
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-[var(--surface)] p-3 text-[12px] leading-relaxed">{renderMessage(template.body, sample)}</pre></div>
        </div>
      </details>;
    })}
  </div>;
}
