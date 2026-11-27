"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { prepareStoreTermsUnit, storeTermsDocumentsSchema, storeTermsSourceSchema } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const path = "/operador/configuracoes/contratos-loja/filiais";

export async function prepareStoreTermsBranch(form: FormData) {
  const { client, user } = await requireOperatorPermission("admin");
  const publication = z.uuid().safeParse(form.get("publication_id"));
  const branch = z.uuid().safeParse(form.get("store_id"));
  if (!publication.success || !branch.success || await isPreviewMode()) redirect("/operador/configuracoes/contratos-loja");
  const target = `${path}?versao=${publication.data}`;
  await requireFreshMfa(client, target);
  const [selected, source] = await Promise.all([
    client.from("store_terms_publications").select("id,version,effective_on,documents").eq("id", publication.data)
      .not("published_at", "is", null).maybeSingle(),
    client.rpc("store_terms_branch_sources", { p_id: publication.data }),
  ]);
  if (selected.error || !selected.data || source.error) redirect(`${target}&erro=consulta`);
  const documents = storeTermsDocumentsSchema.safeParse(selected.data.documents);
  const units = z.array(storeTermsSourceSchema).safeParse(source.data);
  const unit = units.success && units.data.find(candidate => candidate.store_id === branch.data);
  if (!documents.success || !unit || !unit.representation_id || unit.variables["unidade.credenciamento_versao"] !== selected.data.version) {
    redirect(`${target}&erro=dados`);
  }
  let rendered;
  try {
    rendered = prepareStoreTermsUnit(documents.data, selected.data.effective_on, unit);
  } catch {
    redirect(`${target}&erro=dados`);
  }
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`${target}&erro=consulta`);
  const { data, error } = await admin.rpc("install_store_terms_branch", { p_id: publication.data, p_actor: user.id, p_unit: rendered });
  if (error || data !== true) redirect(`${target}&erro=dados`);
  redirect(`${target}&resultado=preparada`);
}
