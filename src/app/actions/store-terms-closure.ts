"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";

const target = "/loja/contratos";

export async function requestStoreTermsClosure(form: FormData) {
  const { client } = await requireRole(["store_admin"]);
  const acceptance = z.uuid().safeParse(form.get("acceptance_id"));
  if (!acceptance.success || form.get("confirm") !== "on" || await isPreviewMode()) {
    redirect(`${target}?encerramento=erro#encerramento`);
  }
  const { data, error } = await client.rpc("request_store_terms_closure", { p_acceptance_id: acceptance.data });
  redirect(`${target}?encerramento=${!error && data === true ? "pedido" : "erro"}#encerramento`);
}

export async function reviewStoreTermsClosure(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const publication = z.uuid().safeParse(form.get("publication_id"));
  const store = z.uuid().safeParse(form.get("store_id"));
  const versions = "/operador/configuracoes/contratos-loja";
  if (!publication.success || !store.success || await isPreviewMode()) redirect(versions);
  const version = `${versions}?versao=${publication.data}`;
  await requireFreshMfa(client, `${version}#pedidos-encerramento`);
  const { data, error } = await client.rpc("review_store_terms_closure", { p_publication_id: publication.data, p_store_id: store.data });
  redirect(`${version}&encerramento=${!error && data === true ? "revisado" : "erro"}#pedidos-encerramento`);
}
