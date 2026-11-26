import Link from "next/link";
import { z } from "zod";
import { proposeStoreTermsPublication, decideStoreTermsPublication } from "@/app/actions/store-terms-publication";
import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const documentSchema = z.array(z.object({ kind: z.string(), title: z.string(), body: z.string() }));
const errors: Record<string, string> = {
  dados: "Confira a versão e a vigência. Mudanças de uma versão já publicada precisam de pelo menos 30 dias de antecedência.",
  versao: "Já existe uma proposta ou publicação com essa versão.",
  documentos: "Os documentos desta versão estão indisponíveis ou contêm campos inválidos.",
  pendencia: "A publicação aguarda a liberação do credenciamento e a conferência dos dados contratuais.",
  decisao: "Não foi possível registrar a decisão. Confira a autoria, a vigência e a situação da proposta.",
};
const messages: Record<string, string> = {
  proposta: "Proposta registrada. Outro administrador deve revisar a versão.",
  publicada: "Versão publicada com a vigência indicada.",
  retirada: "Proposta retirada.",
};

export default async function StoreTermsSettings({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client, user } = await requireOperatorPermission("admin");
  const [params, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const requested = z.uuid().safeParse(params.versao);
  const [history, detail] = preview ? [{ data: [], error: null }, { data: null, error: null }] : await Promise.all([
    client.from("store_terms_publications").select("id,version,effective_on,proposed_by,published_at,withdrawn_at")
      .order("proposed_at", { ascending: false }).limit(30),
    requested.success ? client.from("store_terms_publications").select("*").eq("id", requested.data).maybeSingle() : { data: null, error: null },
  ]);
  const selected = detail.data;
  const [current, readiness] = preview ? [{ data: null, error: null }, { data: false, error: null }] : await Promise.all([
    client.from("store_terms_publications").select("version,effective_on,documents").not("published_at", "is", null)
      .lt("effective_on", selected?.published_at ? selected.effective_on : "9999-12-31")
      .order("effective_on", { ascending: false }).limit(1).maybeSingle(),
    selected && !selected.published_at && !selected.withdrawn_at
      ? client.rpc("store_terms_publication_ready", { p_id: selected.id }) : { data: false, error: null },
  ]);
  if (history.error || detail.error || current.error || readiness.error) throw new Error("Não foi possível carregar os contratos da loja.");
  const documents = selected ? documentSchema.parse(selected.documents) : [];
  const prior = current.data ? documentSchema.parse(current.data.documents) : [];
  const compare = new Map(prior.map(item => [item.kind, item.body]));
  const status = params.resultado && Object.hasOwn(messages, params.resultado) ? messages[params.resultado] : null;
  const error = params.erro && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;
  const pending = selected && !selected.published_at && !selected.withdrawn_at;
  return <>
    <SettingsPageHeading section="contratos-loja" />
    {status && <p className="info-banner" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="settings-section-body">
      <section className="detail-card is-wide">
        <h2>Preparar nova versão</h2>
        <p>O sistema guarda os documentos desta versão para a revisão de outro administrador.</p>
        {preview ? <p>As ações ficam disponíveis no ambiente autenticado.</p> : <SettingsForm formKey="storeTermsPublication" action={proposeStoreTermsPublication} className="decision-form">
          <div className="form-field"><label htmlFor="store-terms-version">Versão</label>
            <input id="store-terms-version" name="version" placeholder="1.0" maxLength={20} required />
          </div>
          <div className="form-field"><label htmlFor="store-terms-effective">Início da vigência</label>
            <input id="store-terms-effective" name="effective_on" type="date" min={todayInBrazil(current.data ? 30 : 0)} required />
          </div>
          <div><SettingsSubmitButton className="button-primary">Preparar para revisão</SettingsSubmitButton></div>
        </SettingsForm>}
      </section>
      <section className="detail-card is-wide">
        <h2>Versões recentes</h2>
        {history.data?.length ? <ul className="is-list">
          {history.data.map(item => <li className="action-item" key={item.id}>
            <div><strong>Versão {item.version}</strong><small>{item.withdrawn_at ? "Retirada" : item.published_at ? "Publicada" : "Em revisão"} · Vigência {formatDay(item.effective_on)}</small></div>
            <Link href={`?versao=${item.id}`} aria-current={item.id === selected?.id ? "page" : undefined} className="button-secondary">Conferir versão {item.version}</Link>
          </li>)}
        </ul> : <p>Nenhuma proposta registrada.</p>}
      </section>
      {selected && <section className="detail-card is-wide">
        <h2>Versão {selected.version}</h2>
        <p>Vigência em {formatDay(selected.effective_on)}. {current.data ? `Comparação com a versão ${current.data.version}.` : "Primeira versão."}</p>
        {documents.map(item => {
          const before = compare.get(item.kind);
          return <details key={item.kind}>
            <summary className="disclosure-button">{item.title} · {before === undefined ? "Novo" : before === item.body ? "Sem alteração" : "Alterado"}</summary>
            <div className={before && before !== item.body ? "grid gap-5 md:grid-cols-2" : ""}>
              {before && before !== item.body && <div className="min-w-0"><h3>Texto anterior</h3><pre className="whitespace-pre-wrap break-words font-sans text-sm">{before}</pre></div>}
              <div className="min-w-0"><h3>Texto desta versão</h3><pre className="whitespace-pre-wrap break-words font-sans text-sm">{item.body}</pre></div>
            </div>
          </details>;
        })}
        {pending && <form action={decideStoreTermsPublication} className="decision-form">
          <input type="hidden" name="publication_id" value={selected.id} />
          {selected.proposed_by === user.id ? <div><SettingsSubmitButton name="decision" value="withdraw" className="button-secondary">Retirar proposta</SettingsSubmitButton></div>
            : readiness.data ? <div><SettingsSubmitButton name="decision" value="publish" className="button-primary">Aprovar e publicar</SettingsSubmitButton></div>
            : <p>A publicação aguarda a liberação do credenciamento e a conferência dos dados contratuais.</p>}
        </form>}
      </section>}
    </div>
  </>;
}
