import { ModalAction } from "@/components/modal-action";
import { SettingsHeading } from "@/components/chronicle/page-header";
import { z } from "zod";
import { submitStoreTermsRepresentation } from "@/app/actions/store-terms-representation";
import { requestStoreTermsClosure } from "@/app/actions/store-terms-closure";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { requireStore } from "@/lib/store/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { StoreTermsSigningForm } from "./signing-form";

const offerSchema = z.object({ id: z.uuid(), title: z.string(), body: z.string(), annex: z.string(),
  version: z.string(), effective_on: z.iso.date(), representative_name: z.string(), accepted: z.boolean(), challenge_id: z.uuid().nullable(),
  acceptance_text: z.string().nullish() });
const noticeSchema = z.object({
  previous_version: z.string(), version: z.string(), effective_on: z.iso.date(),
  previous_body: z.string(), upcoming_body: z.string(), previous_annex: z.string(), upcoming_annex: z.string(),
});
const closureSchema = z.object({ acceptance_id: z.uuid(), requested_at: z.string().nullable(), reviewed_at: z.string().nullable() });
const matrixHistorySchema = z.array(z.object({ store_id: z.uuid(), store_name: z.string(), current_version: z.string().nullable(),
  accepted_version: z.string().nullable(), accepted_at: z.string().nullable(), acceptance_id: z.uuid().nullable() }));

const uploadMessages: Record<string, string> = { enviada: "Documento enviado para conferência.", arquivo: "Selecione um arquivo PDF, JPG ou PNG de até 5 MB.",
  pendente: "Confira o estado do último envio. Se a transferência foi interrompida, tente novamente em 15 minutos.", indisponivel: "Não foi possível enviar o documento. Atualize a página antes de tentar novamente." };

export default async function StoreTermsPage({ searchParams }: { searchParams: Promise<{ prova?: string; encerramento?: string }> }) {
  const { client, membership, storeName, storeId } = await requireStore(true);
  const [query, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const [{ data, error }, history, pilot, proof, matrix, notice, closure] = membership.role === "store_admin" && !preview ? await Promise.all([
    client.rpc("store_terms_signing_context"),
    client.from("store_terms_acceptances").select("id,document_version,accepted_at").eq("store_id", storeId)
      .order("accepted_at", { ascending: false }).limit(30),
    client.from("store_terms_pilot").select("enabled").eq("store_id", storeId).maybeSingle(),
    client.from("store_terms_representation").select("status,review_note").eq("store_id", storeId)
      .in("status", ["pending", "approved", "rejected"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    client.rpc("store_terms_matrix_history"),
    client.rpc("store_terms_upcoming_notice"),
    client.rpc("store_terms_closure_context"),
  ]) : [{ data: null, error: null }, { data: null, error: null }, { data: null, error: null }, { data: null, error: null },
    { data: null, error: null }, { data: null, error: null }, { data: null, error: null }];
  const parsed = offerSchema.safeParse(data);
  const upcoming = noticeSchema.safeParse(notice.data);
  const request = closureSchema.safeParse(closure.data);
  const branches = matrixHistorySchema.safeParse(matrix.data);
  return <div className="settings-stack">
    <SettingsHeading title="Contratos da loja" description={storeName} />
    {upcoming.success && <section className="settings-card" id="alteracao-contratual">
      <h2>Alteração do contrato</h2>
      <p className="info-banner" role="status">A vigência da versão {upcoming.data.version} está prevista para {formatDay(upcoming.data.effective_on)}.</p>
      <div className="chronicle-header-actions">
      <ModalAction label="Comparar condições comerciais" triggerClassName="chronicle-button" wide>
        <div className="settings-contract-compare">
          <div className="min-w-0"><h3>Versão aceita {upcoming.data.previous_version}</h3><pre className="settings-contract-text">{upcoming.data.previous_annex}</pre></div>
          <div className="min-w-0"><h3>Versão {upcoming.data.version}</h3><pre className="settings-contract-text">{upcoming.data.upcoming_annex}</pre></div>
        </div>
      </ModalAction>
      <ModalAction label="Comparar contrato e anexos" triggerClassName="chronicle-button" wide>
        <div className="settings-contract-compare">
          <div className="min-w-0"><h3>Versão aceita {upcoming.data.previous_version}</h3><pre className="settings-contract-text">{upcoming.data.previous_body}</pre></div>
          <div className="min-w-0"><h3>Versão {upcoming.data.version}</h3><pre className="settings-contract-text">{upcoming.data.upcoming_body}</pre></div>
        </div>
      </ModalAction>
      </div>
      {request.success && <p><a className="button-secondary" href="#encerramento">Ver pedido de encerramento</a></p>}
    </section>}
    {pilot.data?.enabled && !parsed.success && <section className="settings-card">
      <h2>Comprovar poderes de representação</h2>
      {query.prova && Object.hasOwn(uploadMessages, query.prova) && <p role={query.prova === "enviada" ? "status" : "alert"}>{uploadMessages[query.prova]}</p>}
      {proof.error ? <p className="form-error" role="alert">Não foi possível consultar o documento enviado.</p> : proof.data?.status === "approved" ? <p>Documento conferido. Acompanhe a disponibilidade do contrato nesta página.</p>
        : proof.data?.status === "pending" ? <p>Documento em conferência pela CredMaisPay.</p> : <>
          {proof.data?.status === "rejected" && <p className="form-error">{proof.data.review_note}</p>}
          <form action={submitStoreTermsRepresentation} className="decision-form">
            <div className="form-field"><label htmlFor="representation-kind">Tipo de documento</label><select id="representation-kind" name="kind" required>
              <option value="contrato_social">Contrato social</option><option value="procuracao">Procuração</option><option value="ccmei">Certificado do MEI</option>
            </select></div>
            <div className="form-field"><label htmlFor="representation-file">Arquivo PDF, JPG ou PNG de até 5 MB</label>
              <input id="representation-file" name="proof" type="file" accept="application/pdf,image/jpeg,image/png" required />
            </div>
            <div><SettingsSubmitButton className="button-primary" pendingLabel="Enviando…">Enviar para conferência</SettingsSubmitButton></div>
          </form>
        </>}
    </section>}
    {error ? <p className="form-error" role="alert">Não foi possível consultar os contratos. Atualize a página.</p> : parsed.success ? <>
      <section className="settings-card">
        <h2>{parsed.data.title}</h2>
        <p>Versão {parsed.data.version} · Vigência em {formatDay(parsed.data.effective_on)}.</p>
        <p>Representante responsável {parsed.data.representative_name}.</p>
        <div id="documentos-credenciamento" tabIndex={-1} className="chronicle-header-actions settings-contract-documents">
          {parsed.data.acceptance_text && !parsed.data.accepted && <ModalAction label="Conferir antes de assinar" triggerClassName="chronicle-button" wide>
            <pre className="settings-contract-text">{parsed.data.acceptance_text}</pre>
          </ModalAction>}
          <ModalAction label="Ler contrato e anexos" triggerClassName="chronicle-button" wide>
            <pre className="settings-contract-text">{parsed.data.body}</pre>
          </ModalAction>
          <ModalAction label="Ler condições comerciais da unidade" triggerClassName="chronicle-button" wide>
            <pre className="settings-contract-text">{parsed.data.annex}</pre>
          </ModalAction>
        </div>
        {parsed.data.accepted && <p className="info-banner" role="status">O aceite desta versão está registrado.</p>}
      </section>
      {!parsed.data.accepted && <StoreTermsSigningForm key={parsed.data.id} offerId={parsed.data.id} existingChallenge={parsed.data.challenge_id} storeName={storeName} />}
    </> : <section className="settings-card"><h2>Nenhum contrato novo disponível</h2><p>Os contratos da unidade aparecem aqui após a preparação do credenciamento pelo atendimento.</p></section>}
    {history.error && <p className="form-error" role="alert">Não foi possível consultar os aceites anteriores.</p>}
    {Boolean(history.data?.length) && <section className="settings-card">
      <h2>Aceites recentes</h2>
      <ul className="is-list">{history.data?.map(item => <li className="action-item" key={item.id}>
        <div><strong>Versão {item.document_version}</strong><small>Aceita em {formatDateTime(item.accepted_at)}</small></div>
        <a className="button-secondary" href={`/api/contratos-loja/${item.id}?unidade=${storeId}`} download>Baixar PDF</a>
      </li>)}</ul>
    </section>}
    {matrix.error && <p className="form-error" role="alert">Não foi possível consultar os aceites das filiais.</p>}
    {branches.success && !!branches.data.length && <section className="settings-card">
      <h2>Contratos das filiais</h2>
      <ul className="is-list">{branches.data.map(branch => <li className="action-item" key={branch.store_id}>
        <div><strong>{branch.store_name}</strong>
          <small>{branch.accepted_at ? `Versão ${branch.accepted_version} aceita em ${formatDateTime(branch.accepted_at)}.` : "Aceite ainda não registrado."}
            {branch.current_version && branch.current_version !== branch.accepted_version && ` Versão ${branch.current_version} pendente.`}</small>
        </div>
        {branch.acceptance_id && <a className="button-secondary" href={`/api/contratos-loja/${branch.acceptance_id}?unidade=${branch.store_id}`} download>Baixar PDF</a>}
      </li>)}</ul>
    </section>}
    {(request.success || query.encerramento === "erro") && <section className="settings-card" id="encerramento">
      <h2>Encerramento do credenciamento</h2>
      {query.encerramento === "erro" && !request.success && <p className="form-error" role="alert">Não foi possível registrar o pedido. Atualize a página e tente de novo.</p>}
      {request.success && (request.data.requested_at
        ? <p role="status">Pedido registrado em {formatDateTime(request.data.requested_at)}. {request.data.reviewed_at
          ? `A CredMaisPay conferiu o pedido em ${formatDateTime(request.data.reviewed_at)}.`
          : "A CredMaisPay vai conferir o pedido."}</p>
        : <div><ModalAction label="Solicitar encerramento" defaultOpen={query.encerramento === "erro"} triggerClassName="chronicle-button">
        {query.encerramento === "erro" && <p className="form-error" role="alert">Não foi possível registrar o pedido. Tente novamente.</p>}
        <form action={requestStoreTermsClosure} className="decision-form">
          <input type="hidden" name="acceptance_id" value={request.data.acceptance_id} />
          <label className="cancel-confirm"><input type="checkbox" name="confirm" required /> Confirmo o pedido de encerramento desta unidade.</label>
          <div><SettingsSubmitButton className="button-primary">Enviar pedido à CredMaisPay</SettingsSubmitButton></div>
        </form></ModalAction></div>)}
    </section>}
  </div>;
}
