// Pure rules of the sales and customers screens of the operator panel (money in integer cents).

/** Brazilian phone as digits with the country code, or null when it cannot be dialed (10 or 11 digits with area code). */
export function dialNumber(phone: string | null | undefined) {
  const digits = String(phone ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  return digits.length === 10 || digits.length === 11 ? `55${digits}` : null;
}

export const telHref = (phone: string | null | undefined) => { const number = dialNumber(phone); return number ? `tel:+${number}` : null; };
export const whatsappHref = (phone: string | null | undefined) => { const number = dialNumber(phone); return number ? `https://wa.me/${number}` : null; };

/** Waiting time lanes of an inbox: under 2 days, under 7 days, older. */
export function waitLane(createdAt: string, now: number) {
  const hours = Math.max(0, (now - Date.parse(createdAt)) / 3_600_000);
  return hours < 48 ? "recente" : hours < 168 ? "semana" : "antigo";
}

/** "há 5 h" / "há 3 dia(s)". */
export function waitText(createdAt: string, now: number) {
  const hours = Math.max(0, Math.floor((now - Date.parse(createdAt)) / 3_600_000));
  return hours < 1 ? "agora há pouco" : hours < 24 ? `há ${hours} h` : `há ${Math.floor(hours / 24)} dia(s)`;
}

/** What approving a cancellation does to the installments: open ones are cancelled, paid ones stay as they are. */
export function cancelEffect(installments: { status: string; amount_cents: number }[]) {
  const open = installments.filter((item) => item.status !== "paid" && item.status !== "cancelled");
  const paid = installments.filter((item) => item.status === "paid");
  return {
    openCount: open.length, openCents: open.reduce((sum, item) => sum + Number(item.amount_cents), 0),
    paidCount: paid.length, paidCents: paid.reduce((sum, item) => sum + Number(item.amount_cents), 0),
  };
}

/** Initials for an avatar (two letters). */
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase() || "?";

/** Reason saved when two similar records are marked as the same person from the review screen. */
export const SIMILAR_LINK_REASON: Record<string, string> = { telefone: "Cadastros parecidos: mesmo telefone, conferido pela equipe", nome: "Cadastros parecidos: mesmo nome e nascimento, conferido pela equipe" };
