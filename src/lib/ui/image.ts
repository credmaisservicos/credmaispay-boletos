/**
 * Shrinks camera photos before upload: longest side up to 2000 px, JPEG ~85%, stepping the quality down
 * until the file is under ~3 MB. PDFs and small images are kept as they are. Runs in the browser only;
 * on any failure the original file is used.
 */
export async function compressImage(file: File, maxSide = 2000, quality = 0.85, maxBytes = 3 * 1024 * 1024): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 700 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext("2d");
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    let blob: Blob | null = null;
    for (const step of [quality, quality - 0.1, quality - 0.2, quality - 0.3]) {
      blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", step));
      if (!blob || blob.size <= maxBytes) break;
    }
    // A small original within the limit (already compressed by the phone) is kept as it is.
    if (!blob || (blob.size >= file.size && file.size <= maxBytes)) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg", lastModified: Date.now() });
  } catch {
    return file;
  }
}

/** Rough photo check on the device: too dark or blurry images get a warning (never blocks). "" = looks fine. */
export async function photoQualityWarning(file: File) {
  if (!file.type.startsWith("image/")) return "";
  try {
    const bitmap = await createImageBitmap(file);
    const width = 320, height = Math.max(1, Math.round(bitmap.height * 320 / bitmap.width));
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return "";
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const { data } = context.getImageData(0, 0, width, height);
    const gray = new Float32Array(width * height);
    let sum = 0;
    for (let i = 0; i < gray.length; i++) { gray[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114; sum += gray[i]; }
    const mean = sum / gray.length;
    // Variance of the Laplacian: low values mean few sharp edges (blurred or shaken photo).
    let lap = 0, count = 0;
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) { const i = y * width + x; const value = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]; lap += value * value; count++; }
    const sharpness = count ? lap / count : 0;
    if (mean < 60) return "A foto parece escura. Se der, tire de novo com mais luz.";
    if (sharpness < 60) return "A foto parece tremida ou desfocada. Se der, tire de novo.";
    return "";
  } catch { return ""; }
}
