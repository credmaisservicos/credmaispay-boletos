"use server";

import { z } from "zod";
import { isPreviewMode } from "@/lib/preview/client";
import { requireStoreCan } from "@/lib/store/context";
import type { ImportColumnModel, ImportKind } from "@/lib/store/import-file";
import type { Tables } from "@/lib/supabase/database.types";

const kindSchema = z.enum(["customers", "products"]);
const modelFields = z.record(z.string().regex(/^[a-z0-9]{1,80}$/), z.string().max(32));

async function importContext(kind: ImportKind) {
  return requireStoreCan(kind === "customers" ? "clientes_importar" : "produtos_importar");
}

export async function listImportColumnModels(unitId: string, kind: ImportKind): Promise<{ models: ImportColumnModel[]; error?: string }> {
  const parsed = kindSchema.safeParse(kind);
  if (!parsed.success) return { models: [], error: "Escolha um tipo de importação válido." };
  const { storeId, client } = await importContext(parsed.data);
  if (storeId !== unitId) return { models: [], error: "A unidade ativa mudou. Selecione o arquivo novamente." };
  if (await isPreviewMode()) return { models: [] };
  const { data, error } = await client.from("import_column_models").select("id, name, columns").eq("store_id", storeId).eq("kind", parsed.data).order("name").limit(100);
  if (error) return { models: [], error: "Não foi possível carregar os modelos da unidade." };
  const rows: Pick<Tables<"import_column_models">, "id" | "name" | "columns">[] = data ?? [];
  return { models: rows.flatMap(row => {
    const fields = modelFields.safeParse(row.columns);
    return fields.success ? [{ id: row.id, name: row.name, columns: fields.data }] : [];
  }) };
}

export async function saveImportColumnModel(unitId: string, kind: ImportKind, name: string, columns: Record<string, string>): Promise<{ model?: ImportColumnModel; error?: string }> {
  const parsed = kindSchema.safeParse(kind);
  if (!parsed.success) return { error: "Escolha um tipo de importação válido." };
  const { storeId, client } = await importContext(parsed.data);
  if (storeId !== unitId) return { error: "A unidade ativa mudou. Selecione o arquivo novamente." };
  if (await isPreviewMode()) return { error: "Entre no painel da loja para salvar o modelo." };
  const label = z.string().trim().min(2).max(60).safeParse(name);
  const fields = modelFields.safeParse(columns);
  if (!label.success || !fields.success || Object.keys(fields.data).length > 64) return { error: "Confira o nome e as colunas do modelo." };
  const { data, error } = await client.rpc("save_store_import_column_model", { p_kind: parsed.data, p_name: label.data, p_columns: fields.data });
  if (error || !data) return { error: "Não foi possível salvar o modelo. Confira as colunas escolhidas." };
  return { model: { id: data, name: label.data, columns: fields.data } };
}
