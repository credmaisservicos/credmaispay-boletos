/** A card entry is an Asaas invoice URL, never a Pix payload to turn into a QR code. */
export function entryCardLink(value: string | null | undefined) {
  return value && /^https:\/\/(?:www\.|sandbox\.)?asaas\.com\/i\/[A-Za-z0-9_-]+\/?$/.test(value) ? value : null;
}

export function entryIssueMessage(status: string | null | undefined) {
  switch (status) {
    case "failed": return "Ainda não foi possível emitir a cobrança da entrada. Atualize esta página em alguns minutos.";
    case "uncertain": return "A emissão da cobrança ainda está em conferência. Aguarde a confirmação antes de tentar outro meio.";
    case "not_configured": return "A emissão da entrada está indisponível. Fale com a CredCompras para continuar.";
    default: return null;
  }
}
