// Presentation of a unit in the owner's list (my_units). Billing detail exists only for the unit's administrators.
const dayFormat = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Sao_Paulo" });
const formatDay = (day) => dayFormat.format(new Date(`${day}T12:00:00-03:00`));

export const unitPlace = (unit) => [unit.city, unit.state].filter(Boolean).join("/") || "Local não informado";

/** Situation of the unit and, for administrators, of its own billing (one unit never explains another). */
export function unitStatus(unit) {
  if (!unit.active) return { label: "Unidade inativa", tone: "bad" };
  if (unit.billing === null || unit.billing === undefined) return { label: "Ativa", tone: "good" };
  if (unit.billing === "blocked") return { label: "Bloqueada por taxa de adesão em atraso", tone: "bad" };
  if (unit.billing === "overdue") return { label: "Cobrança em atraso", tone: "warn" };
  if (unit.billing === "open") return { label: "Cobrança em aberto", tone: "warn" };
  if (unit.billing === "trial") return { label: `Cobrança começa em ${unit.billing_start ? formatDay(unit.billing_start) : "breve"}`, tone: "neutral" };
  return { label: "Cobrança em dia", tone: "good" };
}

export const REQUEST_STATUS = {
  pending: { label: "Aguardando análise da CredMaisPay", tone: "neutral" },
  needs_correction: { label: "A CredMaisPay pediu correção", tone: "warn" },
  rejected: { label: "Não aprovada", tone: "bad" },
};

/** Switcher entries: the same units, short place line. */
export const switcherUnits = (units) => units.map((unit) => ({ id: unit.store_id, name: unit.name, place: unitPlace(unit), active: unit.active }));
