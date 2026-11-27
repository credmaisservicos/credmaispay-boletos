const BRAZIL_TIME_ZONE = "America/Sao_Paulo";

/** Formats amounts already expressed in reais. Use formatCents for stored money. */
export const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const formatCents = (cents: number) => brl.format(cents / 100);

const mediumDay = new Intl.DateTimeFormat("pt-BR", { dateStyle: "medium", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", timeZone: "UTC" });
const longDay = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "UTC" });
const numericDay = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" });
const month = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" });
const brazilShortDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: BRAZIL_TIME_ZONE });
const brazilDateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: BRAZIL_TIME_ZONE });
const brazilCalendar = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: BRAZIL_TIME_ZONE });

// A calendar date represents the indicated day, independently of the time zone on the device.
const calendarDate = (day: string) => new Date(`${day}T12:00:00Z`);
export const formatDay = (day: string) => mediumDay.format(calendarDate(day));
export const formatShortDay = (day: string) => shortDay.format(calendarDate(day));
export const formatLongDay = (day: string) => longDay.format(calendarDate(day));
export const formatCalendarDate = (day: string) => numericDay.format(calendarDate(day));
export const formatMonth = (day: string) => month.format(calendarDate(day.slice(0, 10)));

export const formatDateTime = (value: string) => brazilDateTime.format(new Date(value));
export const formatBrazilShortDate = (value: string) => brazilShortDate.format(new Date(value));
export const brazilDayFromInstant = (value: string | Date) => brazilCalendar.format(typeof value === "string" ? new Date(value) : value);

/** Calendar date in Brasília as YYYY-MM-DD. */
export const todayInBrazil = (offsetDays = 0) => brazilDayFromInstant(new Date(Date.now() + offsetDays * 86_400_000));

/** Local timestamp for data saved on the same device that displays it. */
export const formatLocalDateTime = (value: string) => new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short",
}).format(new Date(value));
