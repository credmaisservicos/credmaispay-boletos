"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { loadStoreTermsPackage } from "@/lib/contracts/store-terms-publication";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";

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
  const { client } = await requireOperatorPermission("admin");
  if (await isPreviewMode()) redirect(`${path}?erro=previa`);
  const id = z.uuid().safeParse(form.get("publication_id"));
  const decision = z.enum(["publish", "withdraw"]).safeParse(form.get("decision"));
  if (!id.success || !decision.success) redirect(`${path}?erro=dados`);
  const target = `${path}?versao=${id.data}`;
  await requireFreshMfa(client, target);
  const publish = decision.data === "publish";
  const { error } = publish ? await client.rpc("publish_store_terms", { p_id: id.data })
    : await client.rpc("withdraw_store_terms_publication", { p_id: id.data });
  if (error) redirect(`${target}&erro=${error.code === "55000" ? "pendencia" : "decisao"}`);
  redirect(`${target}&resultado=${publish ? "publicada" : "retirada"}`);
}
