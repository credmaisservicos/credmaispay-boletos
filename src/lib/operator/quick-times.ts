/** Quick moments for snoozing and reminders, in Brazil time (-03:00, no daylight saving). */
export const QUICK_TIMES = { "1h": "Em 1 hora", tarde: "Hoje às 18h", amanha: "Amanhã às 9h", segunda: "Segunda às 9h" } as const;
export type QuickTime = keyof typeof QUICK_TIMES;

const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;

/** The instant for a quick option. "tarde" after 18h moves to tomorrow 9h; "segunda" is always the next Monday. */
export function quickTime(option: QuickTime, now = new Date()): Date {
  if (option === "1h") return new Date(now.getTime() + 60 * 60 * 1000);
  const local = new Date(now.getTime() - BRT_OFFSET_MS);
  const at = (days: number, hour: number) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + days, hour) + BRT_OFFSET_MS);
  if (option === "tarde") return local.getUTCHours() < 18 ? at(0, 18) : at(1, 9);
  if (option === "amanha") return at(1, 9);
  const untilMonday = (8 - local.getUTCDay()) % 7 || 7;
  return at(untilMonday, 9);
}

export const isQuickTime = (value: string): value is QuickTime => Object.hasOwn(QUICK_TIMES, value);
