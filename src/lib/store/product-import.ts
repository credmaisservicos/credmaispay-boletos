import type { Json } from "@/lib/supabase/database.types";

export const PRODUCT_IMPORT_PATH = "/loja/produtos/importar";
export const PRODUCT_IMPORT_MAX_ROWS = 500;
export const PRODUCT_IMPORT_MAX_BYTES = 262_144;

export function parseProductImportRows(value: FormDataEntryValue | null): Json[] | null {
  if (typeof value !== "string" || new TextEncoder().encode(value).byteLength > PRODUCT_IMPORT_MAX_BYTES) return null;
  try {
    const rows: unknown = JSON.parse(value, (_key, field: unknown) => {
      if (typeof field === "number" && !Number.isFinite(field)) throw new RangeError("Invalid JSON number");
      return field;
    });
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > PRODUCT_IMPORT_MAX_ROWS ||
      rows.some(row => !row || typeof row !== "object" || Array.isArray(row))) return null;
    return rows as Json[];
  } catch {
    return null;
  }
}
