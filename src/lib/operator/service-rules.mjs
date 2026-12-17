const HOUR = 36e5;
const brazilDay = (ms) => new Date(ms - 3 * HOUR).getUTCDay();

/** SLA of a customer request: one business day. shortcut: skips weekends only, not holidays; add a holiday list when the team needs it. */
export function slaStatus(createdIso, now = Date.now()) {
  let due = Date.parse(createdIso) + 24 * HOUR;
  while ([0, 6].includes(brazilDay(due))) due += 24 * HOUR;
  return deadlineStatus(due, now);
}

export function deadlineStatus(due, now = Date.now()) {
  const minutes = Math.round(Math.abs(due - now) / 60000);
  const span = minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} dias`;
  return due >= now ? { late: false, text: `vence em ${span}` } : { late: true, text: `atrasado ${span}` };
}

/** tel: and WhatsApp links from a Brazilian phone (10 or 11 digits, optional 55); null when unusable. */
export function contactLinks(phone, name = "", message = "") {
  let digits = String(phone ?? "").replace(/\D/g, "");
  if (digits.length > 11 && digits.startsWith("55")) digits = digits.slice(2);
  if (!/^\d{10,11}$/.test(digits)) return null;
  const text = message || `Olá${name ? `, ${name.split(" ")[0]}` : ""}! Aqui é a CredCompras. Estamos entrando em contato sobre o seu pedido no app.`;
  return { tel: `tel:+55${digits}`, wa: `https://wa.me/55${digits}?text=${encodeURIComponent(text)}` };
}

/** Fills {nome}, {primeiro_nome} and {loja} of a saved reply; null when other placeholders remain. */
export function fillReply(body, vars) {
  const values = { nome: vars.nome, primeiro_nome: vars.nome?.split(" ")[0], loja: vars.loja };
  const text = body.replace(/\{(nome|primeiro_nome|loja)\}/g, (match, key) => values[key] || match);
  return /\{[a-z_]+\}/.test(text) ? null : text;
}

/** Average of 1-5 ratings, or null without any. */
export function averageStars(values) {
  const valid = values.filter((value) => Number.isFinite(value) && value >= 1 && value <= 5);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}
