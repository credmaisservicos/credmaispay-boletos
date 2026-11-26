"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireRole } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const bucket = "store-terms-representation";
const storePage = "/loja/contratos";

export async function submitStoreTermsRepresentation(form: FormData) {
  const { client, membership } = await requireRole(["store_admin"]);
  if (await isPreviewMode()) redirect(`${storePage}?prova=indisponivel`);
  const kind = z.enum(["contrato_social", "procuracao", "ccmei"]).safeParse(form.get("kind"));
  const file = form.get("proof");
  if (!kind.success || !(file instanceof File) || file.size < 4 || file.size > 5 * 1024 * 1024) redirect(`${storePage}?prova=arquivo`);
  const bytes = await file.arrayBuffer().then(value => new Uint8Array(value)).catch(() => null);
  if (!bytes) redirect(`${storePage}?prova=arquivo`);
  const type = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? { mime: "image/jpeg", ext: "jpg" }
    : bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 ? { mime: "image/png", ext: "png" }
    : bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 ? { mime: "application/pdf", ext: "pdf" } : null;
  if (!type) redirect(`${storePage}?prova=arquivo`);
  const { data, error } = await client.rpc("reserve_store_terms_representation", { p_kind: kind.data, p_extension: type.ext });
  const upload = z.object({ id: z.uuid(), path: z.string() }).safeParse(data);
  if (error || !upload.success || upload.data.path !== `${membership.store_id}/${upload.data.id}.${type.ext}`) {
    redirect(`${storePage}?prova=${error?.code === "23505" ? "pendente" : "indisponivel"}`);
  }
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`${storePage}?prova=indisponivel`);
  const { error: uploadError } = await admin.storage.from(bucket).upload(upload.data.path, bytes, { contentType: type.mime, upsert: false, cacheControl: "0" })
    .catch(() => ({ error: true }));
  // A response can fail after the object was written. The database confirms the object and the unit before marking it pending.
  const { error: submitError } = await client.rpc("submit_store_terms_representation", { p_id: upload.data.id });
  if (submitError) redirect(`${storePage}?prova=${uploadError ? "indisponivel" : "pendente"}`);
  redirect(`${storePage}?prova=enviada`);
}

export async function reviewStoreTermsRepresentation(form: FormData) {
  const { client } = await requireOperatorPermission("admin");
  const ids = z.object({ proof: z.uuid(), store: z.uuid(), decision: z.enum(["approve", "reject"]) }).safeParse({
    proof: form.get("proof_id"), store: form.get("store_id"), decision: form.get("decision"),
  });
  if (!ids.success) redirect("/operador/lojas");
  const target = `/operador/lojas/${ids.data.store}`;
  if (await isPreviewMode()) redirect(`${target}?prova=erro#credenciamento`);
  const note = z.string().trim().max(500).safeParse(form.get("review_note"));
  const approve = ids.data.decision === "approve";
  if (!approve && (!note.success || note.data.length < 5)) redirect(`${target}?prova=motivo#credenciamento`);
  await requireFreshMfa(client, `${target}#credenciamento`);
  const { error } = await client.rpc("review_store_terms_representation", { p_id: ids.data.proof, p_approve: approve, p_note: !approve && note.success ? note.data : null });
  redirect(`${target}?prova=${error?.code === "55000" ? "abrir" : error ? "erro" : "conferida"}#credenciamento`);
}
