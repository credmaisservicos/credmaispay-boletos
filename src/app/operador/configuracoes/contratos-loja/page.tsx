import Link from "next/link";
import { z } from "zod";
import { proposeStoreTermsPublication, decideStoreTermsPublication } from "@/app/actions/store-terms-publication";
import { reviewStoreTermsClosure } from "@/app/actions/store-terms-closure";
import { SettingsForm, SettingsSubmitButton } from "@/components/operator/settings-form";
import { storeTermsDocumentsSchema, storeTermsSourceSchema, storeTermsUnitVariables } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import { SettingsPageHeading, type SettingsSearchParams } from "../settings-page-heading";

const closureRequestsSchema = z.array(z.object({ store_id: z.uuid(), store_name: z.string(), requested_at: z.string(), reviewed_at: z.string().nullable() }));
const errors: Record<string, string> = {
  dados: "Confira a versão e a vigência. Mudanças de uma versão já publicada precisam de pelo menos 30 dias de antecedência.",
  versao: "Já existe uma proposta ou publicação com essa versão.",
  documentos: "Os documentos desta versão estão indisponíveis ou contêm campos inválidos.",
  unidades: "Confira os dados e as regras do Anexo I de todas as unidades do piloto. Se houve alteração no cadastro, recarregue a proposta.",
  pendencia: "A publicação aguarda a liberação do credenciamento e a conferência dos dados contratuais.",
  decisao: "Não foi possível registrar a decisão. Confira a autoria, a vigência e a situação da proposta.",
};
const messages: Record<string, string> = {
  proposta: "Proposta registrada. Outro administrador deve revisar a versão.",
  preparada: "As ofertas das unidades foram preparadas. A publicação depende da segunda aprovação e da liberação do credenciamento.",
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
  const pending = selected && !selected.published_at && !selected.withdrawn_at;
  const [current, readiness, sources, closures] = preview ? [
    { data: null, error: null }, { data: false, error: null }, { data: [], error: null }, { data: null, error: null },
  ] : await Promise.all([
    client.from("store_terms_publications").select("version,effective_on,documents").not("published_at", "is", null)
      .lt("effective_on", selected?.published_at ? selected.effective_on : "9999-12-31")
      .order("effective_on", { ascending: false }).limit(1).maybeSingle(),
    pending
      ? client.rpc("store_terms_publication_ready", { p_id: selected.id }) : { data: false, error: null },
    pending ? client.rpc("store_terms_release_sources", { p_id: selected.id }) : { data: [], error: null },
    selected?.published_at ? client.rpc("store_terms_closure_requests", { p_publication_id: selected.id }) : { data: null, error: null },
  ]);
  if (history.error || detail.error || current.error || readiness.error) throw new Error("Não foi possível carregar os contratos da loja.");
  const units = z.array(storeTermsSourceSchema).safeParse(sources.data);
  const closureRequests = closureRequestsSchema.safeParse(closures.data);
  const documents = selected ? storeTermsDocumentsSchema.parse(selected.documents) : [];
  const prior = current.data ? storeTermsDocumentsSchema.parse(current.data.documents) : [];
  const compare = new Map(prior.map(item => [item.kind, item.body]));
  const status = params.resultado && Object.hasOwn(messages, params.resultado) ? messages[params.resultado] : null;
  const error = params.erro && Object.hasOwn(errors, params.erro) ? errors[params.erro] : null;
  return <>
    <SettingsPageHeading section="contratos-loja" />
    {status && <p className="info-banner" role="status">{status}</p>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="settings-section-body">
      <section className="detail-card is-wide">
        <h2>Minutas para conferência</h2>
        <p>Para revisão interna. A liberação para aceite depende da confirmação da credora e da aprovação das condições de cada unidade.</p>
        <div className="flex flex-wrap gap-2">
          <a className="button-secondary" href="/operador/configuracoes/contratos-loja/minutas?contrato=credmaispay-loja">CredMaisPay e loja (PDF)</a>
          <a className="button-secondary" href="/operador/configuracoes/contratos-loja/minutas?contrato=loja-cliente">Loja e cliente (PDF)</a>
        </div>
      </section>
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
        {selected.published_at && <div className="flex flex-wrap gap-2">
          <Link className="button-secondary" href={`/operador/configuracoes/contratos-loja/filiais?versao=${selected.id}`}>Adesão de filiais</Link>
          <a className="button-secondary" href={`/operador/configuracoes/contratos-loja/exportar?versao=${selected.id}`} download>Exportar aceites em CSV</a>
        </div>}
        {closures.error ? <p className="form-error" role="alert">Não foi possível consultar os pedidos de encerramento.</p> : closureRequests.success && !!closureRequests.data.length && <div className="mt-4" id="pedidos-encerramento">
          <h3>Pedidos de encerramento</h3>
          {params.encerramento === "revisado" && <p className="info-banner" role="status">Conferência registrada.</p>}
          {params.encerramento === "erro" && <p className="form-error" role="alert">Não foi possível registrar a conferência.</p>}
          <ul className="is-list">{closureRequests.data.map(item => <li className="action-item" key={item.store_id}>
            <div><strong>{item.store_name}</strong><small>Recebido em {formatDateTime(item.requested_at)}.
              {item.reviewed_at && ` Conferido em ${formatDateTime(item.reviewed_at)}.`}</small></div>
            <div className="flex flex-wrap gap-2">
              <Link href={`/operador/lojas/${item.store_id}?aba=config#credenciamento`} className="button-secondary">Abrir loja</Link>
              {item.reviewed_at && <Link href={`/operador/configuracoes/contratos-loja/encerramento?versao=${selected.id}&loja=${item.store_id}`} prefetch={false} className="button-secondary">Ver prévia do encerramento</Link>}
              {!item.reviewed_at && <form action={reviewStoreTermsClosure}>
                <input type="hidden" name="publication_id" value={selected.id} />
                <input type="hidden" name="store_id" value={item.store_id} />
                <SettingsSubmitButton className="button-secondary">Registrar conferência</SettingsSubmitButton>
              </form>}
            </div>
          </li>)}</ul>
        </div>}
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
        {pending && <section className="mt-4">
          <h3>Condições das unidades do piloto</h3>
          {sources.error || !units.success ? <p className="form-error" role="alert">Não foi possível consultar as condições.</p> : units.data.length ? units.data.map(unit => {
            const variables: Record<string, string | undefined> = storeTermsUnitVariables(unit, selected.effective_on);
            const missing = new Set<string>();
            const annex = documents.find(document => document.kind === "condicoes_comerciais")?.body ?? "";
            const previewBody = annex.replace(/\{\{([a-z0-9_.]+)\}\}/g, (_, name: string) => {
              const value = variables[name];
              if (value && !/\{\{|\}\}/.test(value)) return value;
              missing.add(name);
              return "Pendente";
            });
            return <details key={unit.store_id}>
              <summary className="disclosure-button">{unit.name}{missing.size || !unit.representation_id ? " · Dados pendentes" : ""}</summary>
              {!unit.representation_id && <p>Falta a conferência dos poderes de representação.</p>}
              {unit.kind === "adesao_unidade" && !variables["unidade.credenciamento_versao"] && <p>Falta o aceite do credenciamento da Matriz.</p>}
              <pre className="whitespace-pre-wrap break-words font-sans text-sm">{previewBody}</pre>
            </details>;
          }) : <p>Nenhuma unidade ativa no piloto.</p>}
        </section>}
        {pending && <form action={decideStoreTermsPublication} className="decision-form">
          <input type="hidden" name="publication_id" value={selected.id} />
          {selected.proposed_by === user.id ? <div className="flex flex-wrap gap-2">
            {units.success && units.data.length > 0 && <SettingsSubmitButton name="decision" value="stage" className="button-primary">Preparar ofertas</SettingsSubmitButton>}
            <SettingsSubmitButton name="decision" value="withdraw" className="button-secondary">Retirar proposta</SettingsSubmitButton>
          </div>
            : readiness.data ? <div><SettingsSubmitButton name="decision" value="publish" className="button-primary">Aprovar e publicar</SettingsSubmitButton></div>
            : <p>A publicação aguarda a liberação do credenciamento e a conferência dos dados contratuais.</p>}
        </form>}
      </section>}
    </div>
  </>;
}
