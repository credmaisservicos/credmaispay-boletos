export type SignaturePoint = { x: number; y: number };

export function movedEnoughToSign(from: SignaturePoint, to: SignaturePoint): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return dx * dx + dy * dy >= 4;
}

export function hasSignatureInk(pixels: ArrayLike<number> | null | undefined): boolean {
  if (!pixels) return false;
  for (let alpha = 3; alpha < pixels.length; alpha += 4) {
    if (pixels[alpha] > 0) return true;
  }
  return false;
}
