import { parseUnitId } from "@/lib/store/active-unit.mjs";

/** A repeated query parameter is an array and has no single intended unit. */
export function payoutNoticeUnit(value: unknown) {
  return typeof value === "string" ? parseUnitId(value) : null;
}

export function payoutNoticeLoginHref(unit: unknown) {
  const id = payoutNoticeUnit(unit);
  return id ? `/entrar?${new URLSearchParams({ erro: "sessao", unidade_aviso: id })}` : "/entrar";
}

export function payoutNoticeLoginStepHref(step: "/entrar/verificar" | "/inicio", unit: unknown) {
  const id = payoutNoticeUnit(unit);
  return id ? `${step}?${new URLSearchParams({ unidade_aviso: id })}` : step;
}

export function payoutNoticeHref(unitId: string) {
  return `/unidades/antecipacao-enviada?${new URLSearchParams({ unidade: unitId })}`;
}
