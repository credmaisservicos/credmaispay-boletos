"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getAccessContext } from "@/lib/auth/access";

const field = (formData: FormData, key: string) => { const value = formData.get(key); return typeof value === "string" ? value.trim() : ""; };
const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;

async function operatorContext() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  return context;
}

/** Registers a file already uploaded to the materials bucket (the database checks the file exists). */
export async function publishMaterial(formData: FormData): Promise<{ ok: boolean; message?: string }> {
  const context = await operatorContext();
  const parsed = z.object({
    title: z.string().min(3).max(120),
    kind: z.enum(["banner", "cartaz", "post", "story", "video", "promocao", "outro"]),
    object_path: z.string().regex(/^materiais\/[0-9a-f-]{36}\.(png|jpg|webp|pdf|mp4)$/),
    mime_type: z.enum(["image/png", "image/jpeg", "image/webp", "application/pdf", "video/mp4"]),
    size: z.number().int().min(1).max(26_214_400),
    audience: z.enum(["all", "segment", "store"]),
  }).safeParse({
    title: field(formData, "title"), kind: field(formData, "kind"), object_path: field(formData, "object_path"),
    mime_type: field(formData, "mime_type"), size: Number(field(formData, "size")), audience: field(formData, "audience"),
  });
  const segment = field(formData, "segment") || null;
  const storeId = z.uuid().safeParse(field(formData, "store_id"));
  if (!parsed.success || (parsed.data.audience === "segment" && !segment) || (parsed.data.audience === "store" && !storeId.success)) return { ok: false, message: "Confira o título, o tipo e o público (escolha o segmento ou a loja)." };
  const startsOn = date(field(formData, "starts_on")), endsOn = date(field(formData, "ends_on"));
  if (startsOn && endsOn && endsOn < startsOn) return { ok: false, message: "A data final deve ser depois da inicial." };
  const { error } = await context.client.rpc("publish_marketing_material", {
    p_title: parsed.data.title, p_description: field(formData, "description").slice(0, 1000), p_kind: parsed.data.kind,
    p_object_path: parsed.data.object_path, p_mime: parsed.data.mime_type, p_size: parsed.data.size,
    p_audience: parsed.data.audience, p_segment: segment, p_starts_on: startsOn, p_ends_on: endsOn, p_caption: field(formData, "caption").slice(0, 2000),
    p_store_id: parsed.data.audience === "store" && storeId.success ? storeId.data : null,
  });
  if (error) return { ok: false, message: "Não foi possível publicar o material." };
  revalidatePath("/operador/materiais");
  revalidatePath("/loja/materiais");
  return { ok: true };
}

export async function publishOpticalMaterialBatch(materials: unknown): Promise<{ ok: boolean; count?: number; message?: string }> {
  const context = await operatorContext();
  const parsed = z.array(z.object({
    title: z.string().min(3).max(120),
    kind: z.enum(["banner", "cartaz", "post", "story", "video", "promocao", "outro"]),
    object_path: z.string().regex(/^materiais\/[0-9a-f-]{36}\.(png|jpg|webp)$/),
    mime_type: z.enum(["image/png", "image/jpeg", "image/webp"]),
    size: z.number().int().min(1).max(26_214_400),
  }).strict()).min(1).max(100).safeParse(materials);
  if (!parsed.success || new Set(parsed.data.map((item) => item.object_path)).size !== parsed.data.length) {
    return { ok: false, message: "Confira os arquivos selecionados e tente novamente." };
  }
  const { data, error } = await context.client.rpc("publish_optical_material_batch", { p_materials: parsed.data });
  if (error) return { ok: false, message: "Não foi possível publicar o lote. Os arquivos enviados foram removidos." };
  revalidatePath("/operador/materiais");
  revalidatePath("/loja/materiais");
  return { ok: true, count: Number(data) };
}

export async function setMaterialActive(formData: FormData) {
  const context = await operatorContext();
  const id = z.uuid().safeParse(field(formData, "id"));
  if (!id.success) redirect("/operador/materiais?erro=ativar");
  const active = field(formData, "active") === "true";
  const { data, error } = await context.client.from("marketing_materials").update({ active }).eq("id", id.data).select("id");
  if (error || !data?.length) redirect("/operador/materiais?erro=ativar");
  revalidatePath("/operador/materiais");
  revalidatePath("/loja/materiais");
  redirect(`/operador/materiais?${active ? "reativado" : "desativado"}=1`);
}
