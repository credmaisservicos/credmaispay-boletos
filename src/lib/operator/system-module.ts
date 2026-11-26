/** Pure rules of the Sistema screens (deadlines, reply library, help search, day groups). */

export const REPLY_FIELDS = ["{primeiro_nome}", "{nome}", "{loja}", "{protocolo}"] as const;
const REPLY_SAMPLE: Record<string, string> = { "{primeiro_nome}": "Maria", "{nome}": "Maria Souza", "{loja}": "Loja Exemplo", "{protocolo}": "CM-0001" };

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

/** Whole days from one yyyy-mm-dd to another (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

/** Legal deadline of a LGPD request: late, due within 3 days, or on time. */
export function lgpdDeadline(dueOn: string, today: string) {
  const days = daysBetween(today, dueOn);
  const tone = days < 0 ? "late" : days <= 3 ? "soon" : "ok";
  const label = days < 0 ? `Atrasado há ${-days} dia(s)` : days === 0 ? "Vence hoje" : `Vence em ${days} dia(s)`;
  return { days, tone, label } as const;
}

export const replyFieldsIn = (body: string) => REPLY_FIELDS.filter((field) => body.includes(field));

/** Reply text as the team sees it after the fields are filled (sample values, preview only). */
export const fillReplySample = (body: string) => REPLY_FIELDS.reduce((text, field) => text.replaceAll(field, REPLY_SAMPLE[field]), body);

/** Title for a duplicated reply, kept within the 80 characters the database accepts. */
export const copyTitle = (title: string) => `Cópia de ${title}`.slice(0, 80);

/** Case and accent-insensitive match of every word of the query against the haystack. */
export function matchesQuery(haystack: string, query: string) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const text = normalize(haystack);
  return words.every((word) => text.includes(word));
}

/** Groups rows by São Paulo calendar day, keeping the order of the input. */
export function groupByDay<T>(rows: T[], at: (row: T) => string) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
  const groups: { day: string; rows: T[] }[] = [];
  for (const row of rows) {
    const day = format.format(new Date(at(row)));
    const last = groups[groups.length - 1];
    if (last?.day === day) last.rows.push(row); else groups.push({ day, rows: [row] });
  }
  return groups;
}

export const SEARCH_TYPES = ["clientes", "solicitacoes", "lojas", "vendas", "boletos", "antecipacoes"] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export const searchType = (value: unknown): SearchType | "" => SEARCH_TYPES.find((item) => item === value) ?? "";

/** What each operator role can do, shown beside the team list. Mirrors private.operator_can. */
export const ROLE_CAPABILITIES: Record<"admin" | "analyst" | "finance", { can: string[]; cannot: string[] }> = {
  admin: { can: ["Tudo que os outros papéis fazem", "Equipe, configurações e mensagens", "Lojas, taxas e WhatsApp", "Encerrar sessões e redefinir 2FA"], cannot: [] },
  analyst: { can: ["Analisar e decidir crédito", "Pedir informação e documentos", "Consultar todas as telas"], cannot: ["Baixas, repasses e mensalidades", "Equipe e configurações"] },
  finance: { can: ["Baixas, boletos e acordos", "Repasses, cancelamentos e mensalidades", "Consultar todas as telas"], cannot: ["Decidir crédito", "Equipe e configurações"] },
};
