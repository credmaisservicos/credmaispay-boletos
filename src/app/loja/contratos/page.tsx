import Link from "next/link";
import { z } from "zod";
import { submitStoreTermsRepresentation } from "@/app/actions/store-terms-representation";
import { SettingsSubmitButton } from "@/components/operator/settings-form";
import { requireStore } from "@/lib/store/context";
import { isPreviewMode } from "@/lib/preview/client";
import { formatDateTime, formatDay } from "@/lib/ui/labels";
import { StoreTermsSigningForm } from "./signing-form";

const offerSchema = z.object({ id: z.uuid(), title: z.string(), body: z.string(), annex: z.string(),
  version: z.string(), effective_on: z.iso.date(), representative_name: z.string(), accepted: z.boolean(), challenge_id: z.uuid().nullable() });

const uploadMessages: Record<string, string> = { enviada: "Documento enviado para conferência.", arquivo: "Selecione um arquivo PDF, JPG ou PNG de até 5 MB.",
  pendente: "Confira o estado do último envio. Se a transferência foi interrompida, tente novamente em 15 minutos.", indisponivel: "Não foi possível enviar o documento. Atualize a página antes de tentar novamente." };

export default async function StoreTermsPage({ searchParams }: { searchParams: Promise<{ prova?: string }> }) {
  const { client, membership, storeName, storeId } = await requireStore(true);
  const [query, preview] = await Promise.all([searchParams, isPreviewMode()]);
  const [{ data, error }, history, pilot, proof] = membership.role === "store_admin" && !preview ? await Promise.all([
    client.rpc("store_terms_signing_context"),
    client.from("store_terms_acceptances").select("id,document_version,accepted_at").eq("store_id", storeId)
      .order("accepted_at", { ascending: false }).limit(30),
    client.from("store_terms_pilot").select("enabled").eq("store_id", storeId).maybeSingle(),
    client.from("store_terms_representation").select("status,review_note").eq("store_id", storeId)
      .in("status", ["pending", "approved", "rejected"]).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]) : [{ data: null, error: null }, { data: null, error: null }, { data: null, error: null }, { data: null, error: null }];
  const parsed = offerSchema.safeParse(data);
  return <main className="page-content ob-page">
    <div className="page-heading"><div><h1>Contratos da loja</h1><p>{storeName}</p></div><Link href="/loja/conta" className="button-secondary">Minha conta</Link></div>
    {pilot.data?.enabled && !parsed.success && <section className="detail-card mb-3">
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
      <section className="detail-card">
        <h2>{parsed.data.title}</h2>
        <p>Versão {parsed.data.version} · Vigência em {formatDay(parsed.data.effective_on)}.</p>
        <p>Representante responsável {parsed.data.representative_name}.</p>
        <details><summary className="disclosure-button">Ler contrato e anexos</summary><pre className="whitespace-pre-wrap break-words font-sans text-sm">{parsed.data.body}</pre></details>
        <details><summary className="disclosure-button">Ler condições comerciais da unidade</summary><pre className="whitespace-pre-wrap break-words font-sans text-sm">{parsed.data.annex}</pre></details>
        {parsed.data.accepted && <p className="info-banner" role="status">O aceite desta versão está registrado.</p>}
      </section>
      {!parsed.data.accepted && <StoreTermsSigningForm key={parsed.data.id} offerId={parsed.data.id} existingChallenge={parsed.data.challenge_id} storeName={storeName} />}
    </> : <section className="detail-card"><h2>Nenhum contrato novo disponível</h2><p>Os contratos da unidade aparecem aqui após a preparação do credenciamento pelo atendimento.</p></section>}
    {history.error && <p className="form-error" role="alert">Não foi possível consultar os aceites anteriores.</p>}
    {Boolean(history.data?.length) && <section className="detail-card mt-3">
      <h2>Aceites recentes</h2>
      <ul className="is-list">{history.data?.map(item => <li className="action-item" key={item.id}>
        <div><strong>Versão {item.document_version}</strong><small>Aceita em {formatDateTime(item.accepted_at)}</small></div>
        <a className="button-secondary" href={`/api/contratos-loja/${item.id}?unidade=${storeId}`} download>Baixar PDF</a>
      </li>)}</ul>
    </section>}
  </main>;
}
