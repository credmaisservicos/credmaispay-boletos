import { z } from "zod";

/**
 * Client of the self-hosted vision worker (OCR and 1:1 face comparison, CPU only, concurrency 1). Server-side only:
 * VISION_URL and VISION_TOKEN are never public. Not configured or unreachable is a visible failure, never a result.
 */
const ocrSchema = z.object({
  pages: z.array(z.object({ page: z.number().int().min(1), text: z.string(), chars: z.number().int().min(0), confidence: z.number().min(0).max(1), unreadable: z.number().int().min(0), source: z.literal("ocr") })),
  total_pages: z.number().int().min(1), truncated: z.boolean(), timed_out: z.boolean(), engine: z.string().max(80), ms: z.number(),
});
const state = <T extends [string, ...string[]]>(values: T) => z.enum(values);
const compareSchema = z.object({
  overall: state(["verified", "failed", "inconclusive"]),
  match: z.object({ state: state(["compatible", "different", "inconclusive"]), cosine: z.number().nullable() }),
  quality: z.object({ state: state(["ok", "inconclusive"]), usable_frames: z.number().int(), document: z.object({ state: z.string(), reasons: z.array(z.string()) }), frames: z.array(z.object({ state: z.string(), reasons: z.array(z.string()) })) }),
  antispoof: z.object({ state: state(["no_signal", "suspect", "inconclusive"]), scores: z.array(z.number()), note: z.string() }),
  thresholds_version: z.string().min(1).max(80).optional(), // Older workers can remain in use during rollout.
  engine: z.string().max(120), ms: z.number(),
});
export type OcrResult = z.infer<typeof ocrSchema>;
export type CompareResult = z.infer<typeof compareSchema>;
export type VisionFailure = "nao_configurado" | "ocupado" | "indisponivel" | "tempo_esgotado" | "recusado" | "resposta_invalida";
type Outcome<T> = { ok: true; value: T } | { ok: false; reason: VisionFailure };

export const visionConfigured = () => Boolean(process.env.VISION_URL && process.env.VISION_TOKEN);
export const VISION_COMPARE_TIMEOUT_MS = 130_000;

async function call<T>(path: string, body: BodyInit, contentType: string, schema: z.ZodType<T>, timeoutMs: number): Promise<Outcome<T>> {
  const base = process.env.VISION_URL?.replace(/\/+$/, ""), token = process.env.VISION_TOKEN;
  if (!base || !token) return { ok: false, reason: "nao_configurado" };
  try {
    const response = await fetch(`${base}${path}`, { method: "POST", body, cache: "no-store", signal: AbortSignal.timeout(timeoutMs), headers: { Authorization: `Bearer ${token}`, "Content-Type": contentType } });
    if (response.status === 429) return { ok: false, reason: "ocupado" };
    if (response.status === 504) return { ok: false, reason: "tempo_esgotado" };
    if ([413, 415, 422].includes(response.status)) return { ok: false, reason: "recusado" };
    if (!response.ok) return { ok: false, reason: "indisponivel" };
    const parsed = schema.safeParse(await response.json());
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, reason: "resposta_invalida" };
  } catch (error) {
    return { ok: false, reason: error instanceof Error && error.name === "TimeoutError" ? "tempo_esgotado" : "indisponivel" };
  }
}

export const visionOcr = (file: Uint8Array) => call("/v1/ocr", new Uint8Array(file), "application/octet-stream", ocrSchema, 130_000);

export const visionCompare = (document: Uint8Array, frames: Uint8Array[]) =>
  call("/v1/identity/compare", JSON.stringify({ document: Buffer.from(document).toString("base64"), frames: frames.map((frame) => Buffer.from(frame).toString("base64")) }), "application/json", compareSchema, VISION_COMPARE_TIMEOUT_MS);

/** OCR text is used instead of the paid vision read only when it is complete and confident: any detected box that could not be read (a possibly lost line) sends the page to the vision read. */
export const OCR_QUALITY = { minConfidence: 0.6, minCharsPerPage: 120 } as const;
export function ocrUsable(result: OcrResult) {
  if (result.timed_out || !result.pages.length || result.pages.some((page) => page.unreadable > 0)) return false;
  const chars = result.pages.reduce((sum, page) => sum + page.chars, 0);
  const weighted = result.pages.reduce((sum, page) => sum + page.confidence * page.chars, 0);
  return chars / result.pages.length >= OCR_QUALITY.minCharsPerPage && chars > 0 && weighted / chars >= OCR_QUALITY.minConfidence;
}
