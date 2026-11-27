"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { loadStoreTermsPackage, prepareStoreTermsUnit, storeTermsDocumentsSchema, storeTermsSourceSchema } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const path = "/operador/configuracoes/contratos-loja";

export async function proposeStoreTermsPublication(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  const version = z.string().trim().regex(/^[0-9]{1,6}\.[0-9]{1,6}(\.[0-9]{1,6})?$/).safeParse(form.get("version"));
  const effectiveOn = z.iso.date().safeParse(form.get("effective_on"));
  if (!version.success || !effectiveOn.success) redirect(`${path}?erro=dados`);
  await requireFreshMfa(client, path);
  const documents = await loadStoreTermsPackage(version.data).catch(() => null);
  if (!documents) redirect(`${path}?erro=documentos`);
  const { data, error } = await client.rpc("propose_store_terms_publication", {
    p_version: version.data, p_effective_on: effectiveOn.data, p_documents: documents,
  });
  if (error || !data) redirect(`${path}?erro=${error?.code === "23505" ? "versao" : "dados"}`);
  redirect(`${path}?versao=${data}&resultado=proposta`);
}

export async function decideStoreTermsPublication(form: FormData) {
  const { client, user } = await requireOperatorPermission("admin");
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  const id = z.uuid().safeParse(form.get("publication_id"));
  const decision = z.enum(["stage", "publish", "withdraw"]).safeParse(form.get("decision"));
  if (!id.success || !decision.success) redirect(`${path}?erro=dados`);
  const target = `${path}?versao=${id.data}`;
  await requireFreshMfa(client, target);
  if (decision.data === "stage") {
    const [proposal, sources] = await Promise.all([
      client.from("store_terms_publications").select("*").eq("id", id.data).maybeSingle(),
      client.rpc("store_terms_release_sources", { p_id: id.data }),
    ]);
    const release = proposal.data;
    if (proposal.error || !release || release.proposed_by !== user.id || release.published_at || release.withdrawn_at) {
      redirect(`${target}&erro=decisao`);
    }
    const documents = storeTermsDocumentsSchema.safeParse(release.documents);
    const official = await loadStoreTermsPackage(release.version).catch(() => null);
    if (!documents.success || !official || official.length !== documents.data.length || official.some(item =>
      !documents.data.some(saved => saved.kind === item.kind && saved.title === item.title && saved.body === item.body))) {
      redirect(`${target}&erro=documentos`);
    }
    const units = z.array(storeTermsSourceSchema).nonempty().safeParse(sources.data);
    if (sources.error || !units.success || units.data.some(unit => !unit.representation_id)) redirect(`${target}&erro=unidades`);
    let rendered;
    try {
      rendered = units.data.map(unit => prepareStoreTermsUnit(official, release.effective_on, unit));
    } catch {
      redirect(`${target}&erro=unidades`);
    }
    const admin = createSupabaseAdminClient();
    if (!admin) redirect(`${target}&erro=decisao`);
    const { error } = await admin.rpc("stage_store_terms_release", { p_id: release.id, p_actor: user.id, p_units: rendered });
    if (error) redirect(`${target}&erro=unidades`);
    redirect(`${target}&resultado=preparada`);
  }
  const publish = decision.data === "publish";
  const { error } = publish ? await client.rpc("publish_store_terms", { p_id: id.data })
    : await client.rpc("withdraw_store_terms_publication", { p_id: id.data });
  if (error) redirect(`${target}&erro=${error.code === "55000" ? "pendencia" : "decisao"}`);
  redirect(`${target}&resultado=${publish ? "publicada" : "retirada"}`);
}
