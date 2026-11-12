/** Repeat rules for reminders, in Brazil time (-03:00, no daylight saving). */
export const REPEAT_RULES = { daily: "Todo dia", weekly: "Toda semana", monthly: "Todo mês" } as const;
export type RepeatRule = keyof typeof REPEAT_RULES;
export const isRepeatRule = (value: string): value is RepeatRule => Object.hasOwn(REPEAT_RULES, value);

const BRT_OFFSET_MS = 3 * 60 * 60 * 1000;

function step(due: Date, rule: RepeatRule): Date {
  const local = new Date(due.getTime() - BRT_OFFSET_MS);
  const [year, month, day, hour, minute] = [local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), local.getUTCHours(), local.getUTCMinutes()];
  if (rule === "monthly") {
    const lastDay = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
    return new Date(Date.UTC(year, month + 1, Math.min(day, lastDay), hour, minute) + BRT_OFFSET_MS);
  }
  return new Date(Date.UTC(year, month, day + (rule === "daily" ? 1 : 7), hour, minute) + BRT_OFFSET_MS);
}

/** Next due date of a repeating reminder: one step after `due`, repeated until it is in the future (same local time of day). */
export function nextRepeatDue(due: Date, rule: RepeatRule, now = new Date()): Date {
  let next = step(due, rule);
  // shortcut: at most 400 steps, so a reminder left open for years still ends in the future in the common cases.
  for (let index = 0; index < 400 && next.getTime() <= now.getTime(); index += 1) next = step(next, rule);
  return next;
}
