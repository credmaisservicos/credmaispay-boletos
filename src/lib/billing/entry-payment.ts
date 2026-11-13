/** A card entry is an Asaas invoice URL, never a Pix payload to turn into a QR code. */
export function entryCardLink(value: string | null | undefined) {
  return value && /^https:\/\/(?:www\.|sandbox\.)?asaas\.com\/i\/[A-Za-z0-9_-]+\/?$/.test(value) ? value : null;
}
