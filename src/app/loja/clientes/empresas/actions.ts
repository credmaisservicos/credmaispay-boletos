"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import type { Json } from "@/lib/supabase/database.types";

const rowSchema = z.object({
  line: z.number().int().min(1).max(1_000_000),
  name: z.string().max(180),
  cnpj: z.string().max(40),
  phone: z.string().max(30),
  email: z.string().max(254),
}).strict();
const rowsSchema = z.array(rowSchema).min(1).max(500);
const previewSchema = z.object({
  total: z.number().int().min(1).max(500), rejected: z.number().int().min(0).max(500),
  rows: z.array(z.object({
    line: z.number().int(), name: z.string().nullable(), cnpj: z.string(),
    action: z.enum(["create", "update", "skip"]).nullable(), error: z.string().nullable(),
    phone: z.string().nullable(), email: z.string().nullable(),
  })),
});
const resultSchema = z.object({
  total: z.number().int(), created: z.number().int(), updated: z.number().int(),
  skipped: z.number().int(), rejected: z.number().int(),
});

type Rows = z.infer<typeof rowsSchema>;
type ImportPreview = z.infer<typeof previewSchema>;
type ImportResult = z.infer<typeof resultSchema>;
type ActionResult<T> = { data: T; error?: never } | { data?: never; error: string };

async function access(unitId: string) {
  const [context, preview] = await Promise.all([requireStoreCan("clientes_importar"), isPreviewMode()]);
  if (preview) return { error: "Entre no painel da loja para importar empresas." } as const;
  if (unitId !== context.storeId) return { error: "A unidade ativa mudou. Confira a unidade e tente novamente." } as const;
  return { context };
}

function validateRows(uploaded: unknown): Rows | null {
  const parsed = rowsSchema.safeParse(uploaded);
  if (!parsed.success || new TextEncoder().encode(JSON.stringify(parsed.data)).byteLength > 262_144) return null;
  return parsed.data;
}

export async function previewCompanyContacts(unitId: string, uploaded: unknown, basisConfirmed: boolean): Promise<ActionResult<ImportPreview>> {
  const authorized = await access(unitId);
  if (authorized.error) return { error: authorized.error };
  if (basisConfirmed !== true) return { error: "Confirme a base legal antes de gerar a prévia." };
  const rows = validateRows(uploaded);
  if (!rows) return { error: "Selecione um arquivo com até 500 linhas válidas e 256 KB." };
  const { data, error } = await authorized.context.client.rpc("preview_store_company_contact_import", {
    p_rows: rows as Json, p_basis_confirmed: true,
  });
  if (error) return { error: "Não foi possível gerar a prévia. Confira os dados e tente novamente." };
  const preview = previewSchema.safeParse(data);
  return preview.success ? { data: preview.data } : { error: "A prévia retornou um formato inesperado." };
}

export async function applyCompanyContacts(unitId: string, uploaded: unknown, basisConfirmed: boolean): Promise<ActionResult<ImportResult>> {
  const authorized = await access(unitId);
  if (authorized.error) return { error: authorized.error };
  if (basisConfirmed !== true) return { error: "Confirme a base legal antes de aplicar a importação." };
  const rows = validateRows(uploaded);
  if (!rows) return { error: "O lote mudou. Selecione o arquivo novamente e gere outra prévia." };
  const { data, error } = await authorized.context.client.rpc("apply_store_company_contact_import", {
    p_rows: rows as Json, p_basis_confirmed: true,
  });
  if (error) return { error: "Não foi possível aplicar o lote. Gere uma nova prévia e tente novamente." };
  const result = resultSchema.safeParse(data);
  if (!result.success) return { error: "Não foi possível confirmar o resultado do lote." };
  revalidatePath("/loja/clientes/empresas");
  return { data: result.data };
}
