import Link from "next/link";
import { z } from "zod";
import { proposeStoreTermsPublication, decideStoreTermsPublication } from "@/app/actions/store-terms-publication";
import { reviewStoreTermsClosure } from "@/app/actions/store-terms-closure";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { storeTermsDocumentsSchema, storeTermsSourceSchema, storeTermsUnitVariables } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime, formatDay, todayInBrazil } from "@/lib/ui/labels";
import "./operator-store-terms.css";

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

export default async function StoreTermsSettings({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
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
  return <AdminScreen>
    <AdminHeading eyebrow="Configurações · loja e atendimento" title="Contratos da loja" description="Revise minutas, publique versões e acompanhe contratos de credenciamento das unidades." actions={<Link className="a2-button" href="/operador/configuracoes/contratos-loja/filiais">Adesão de filiais</Link>} />
    {status && <AdminAlert tone="success">{status}</AdminAlert>}{error && <AdminAlert tone="danger">{error}</AdminAlert>}
    <AdminPanel title="Minutas para conferência" description="Uso interno. A liberação para aceite depende da confirmação da credora e da aprovação das condições de cada unidade.">
      <div className="a2-terms-actions"><a className="a2-button" href="/operador/configuracoes/contratos-loja/minutas?contrato=credmaispay-loja">CredCompras e loja (PDF)</a><a className="a2-button" href="/operador/configuracoes/contratos-loja/minutas?contrato=loja-cliente">Loja e cliente (PDF)</a></div>
    </AdminPanel>
    <AdminPanel title="Preparar nova versão" description="A proposta será salva para revisão de outro administrador antes da publicação.">
      {preview ? <AdminAlert tone="info">As ações de publicação ficam disponíveis no ambiente autenticado.</AdminAlert> : <AdminSettingsForm formKey="storeTermsPublication" className="a2-terms-form" action={proposeStoreTermsPublication}>
        <label className="a2-field" htmlFor="store-terms-version"><span>Versão</span><input id="store-terms-version" name="version" placeholder="1.0" maxLength={20} required /></label>
        <label className="a2-field" htmlFor="store-terms-effective"><span>Início da vigência</span><input id="store-terms-effective" name="effective_on" type="date" min={todayInBrazil(current.data ? 30 : 0)} required /></label>
        <AdminSubmit className="is-primary">Preparar para revisão</AdminSubmit>
      </AdminSettingsForm>}
    </AdminPanel>

    <AdminPanel title="Versões recentes" description="Propostas, publicações e retiradas mais recentes.">
      {history.data?.length ? <ul className="a2-terms-history">{history.data.map(item => <li key={item.id}>
        <div><strong>Versão {item.version}</strong><small>{item.withdrawn_at ? "Retirada" : item.published_at ? "Publicada" : "Em revisão"} · Vigência {formatDay(item.effective_on)}</small></div>
        <Link className="a2-button" href={"?versao=" + item.id} aria-current={item.id === selected?.id ? "page" : undefined}>Conferir versão</Link>
      </li>)}</ul> : <AdminEmpty title="Nenhuma proposta registrada" description="Prepare uma nova versão para iniciar a revisão." />}
    </AdminPanel>

    {selected && <AdminPanel title={"Versão " + selected.version} description={"Vigência em " + formatDay(selected.effective_on) + ". " + (current.data ? "Comparação com a versão " + current.data.version + "." : "Primeira versão.")} actions={selected.published_at && <>
      <Link className="a2-button" href={"/operador/configuracoes/contratos-loja/filiais?versao=" + selected.id}>Adesão de filiais</Link><a className="a2-button" href={"/operador/configuracoes/contratos-loja/exportar?versao=" + selected.id} download>Exportar aceites CSV</a>
    </>}>
      {closures.error ? <AdminAlert tone="warning">Não foi possível consultar os pedidos de encerramento.</AdminAlert> : closureRequests.success && !!closureRequests.data.length && <section className="a2-terms-closures" id="pedidos-encerramento">
        <header><h3>Pedidos de encerramento</h3>{params.encerramento === "revisado" && <AdminBadge tone="success">Conferência registrada</AdminBadge>}{params.encerramento === "erro" && <AdminAlert tone="danger">Não foi possível registrar a conferência.</AdminAlert>}</header>
        <ul>{closureRequests.data.map(item => <li key={item.store_id}><div><strong>{item.store_name}</strong><small>Recebido em {formatDateTime(item.requested_at)}{item.reviewed_at && " · Conferido em " + formatDateTime(item.reviewed_at)}</small></div>
          <div className="a2-terms-actions"><Link className="a2-button" href={"/operador/lojas/" + item.store_id + "?aba=config#credenciamento"}>Abrir loja</Link>
            {item.reviewed_at && <Link href={"/operador/configuracoes/contratos-loja/encerramento?versao=" + selected.id + "&loja=" + item.store_id} prefetch={false} className="a2-button">Prévia do encerramento</Link>}
            {!item.reviewed_at && <form action={reviewStoreTermsClosure}><input type="hidden" name="publication_id" value={selected.id} /><input type="hidden" name="store_id" value={item.store_id} /><AdminSubmit>Registrar conferência</AdminSubmit></form>}
          </div>
        </li>)}</ul>
      </section>}

      <div className="a2-terms-documents">{documents.map(item => {
        const before = compare.get(item.kind);
        const changed = before !== undefined && before !== item.body;
        return <details key={item.kind}><summary>{item.title}<AdminBadge tone={before === undefined ? "info" : changed ? "warning" : "neutral"}>{before === undefined ? "Novo" : changed ? "Alterado" : "Sem alteração"}</AdminBadge></summary>
          <div className={changed ? "a2-terms-compare" : ""}>{changed && <section><h4>Texto anterior</h4><pre>{before}</pre></section>}<section><h4>Texto desta versão</h4><pre>{item.body}</pre></section></div>
        </details>;
      })}</div>

      {pending && <section className="a2-terms-units"><header><div><h3>Condições das unidades do piloto</h3><p>Confira os dados preenchidos no Anexo I antes da segunda aprovação.</p></div></header>
        {sources.error || !units.success ? <AdminAlert tone="danger">Não foi possível consultar as condições.</AdminAlert> : units.data.length ? units.data.map(unit => {
          const variables: Record<string, string | undefined> = storeTermsUnitVariables(unit, selected.effective_on);
          const missing = new Set<string>();
          const annex = documents.find(document => document.kind === "condicoes_comerciais")?.body ?? "";
          const previewBody = annex.replace(/\{\{([a-z0-9_.]+)\}\}/g, (_, name: string) => {
            const value = variables[name];
            if (value && !/\{\{|\}\}/.test(value)) return value;
            missing.add(name);
            return "Pendente";
          });
          const hasPending = missing.size > 0 || !unit.representation_id;
          return <details key={unit.store_id}><summary>{unit.name}<AdminBadge tone={hasPending ? "warning" : "success"}>{hasPending ? "Dados pendentes" : "Conferido"}</AdminBadge></summary>
            {!unit.representation_id && <p>Falta conferir os poderes de representação.</p>}
            {unit.kind === "adesao_unidade" && !variables["unidade.credenciamento_versao"] && <p>Falta o aceite do credenciamento da Matriz.</p>}
            <pre>{previewBody}</pre>
          </details>;
        }) : <AdminEmpty title="Nenhuma unidade ativa no piloto" />}
      </section>}

      {pending && <form action={decideStoreTermsPublication} className="a2-terms-decision"><input type="hidden" name="publication_id" value={selected.id} />
        {selected.proposed_by === user.id ? <><p>Você criou esta proposta. Outro administrador precisa revisar e decidir sobre a publicação.</p><div className="a2-terms-actions">
          {units.success && units.data.length > 0 && <AdminSubmit name="decision" value="stage" className="is-primary">Preparar ofertas</AdminSubmit>}
          <AdminSubmit name="decision" value="withdraw">Retirar proposta</AdminSubmit>
        </div></> : readiness.data ? <><p>A conferência está pronta para a segunda aprovação.</p><AdminSubmit name="decision" value="publish" className="is-primary">Aprovar e publicar</AdminSubmit></>
          : <AdminAlert tone="warning">A publicação aguarda a liberação do credenciamento e a conferência dos dados contratuais.</AdminAlert>}
      </form>}
    </AdminPanel>}
  </AdminScreen>;
}
