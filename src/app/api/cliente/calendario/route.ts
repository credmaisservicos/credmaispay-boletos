import { loadCustomerOverview, openItems } from "@/lib/customer/session";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const escape = (text: string) => text.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, "\\n");

/** Calendar file (.ics) with every open due date, with a reminder the day before. */
export async function GET() {
  const overview = await loadCustomerOverview();
  if (!overview) return new Response("Entre no app para baixar o calendário.", { status: 401 });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const events = openItems(overview).filter((item) => !item.late && item.label !== "Entrada").map((item) => {
    const date = item.due_on.replace(/-/g, "");
    return ["BEGIN:VEVENT", `UID:${item.key}@credmaispay`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${escape(`Vencimento CredMaisPay: ${money(item.amount_cents)}`)}`,
      `DESCRIPTION:${escape(`${item.label} · ${item.purchase.product}. Pague pelo app: ${base}/cliente`)}`, "BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", "DESCRIPTION:Parcela vence amanhã", "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CredMaisPay//Crediario//PT", "CALSCALE:GREGORIAN", "X-WR-CALNAME:CredMaisPay - vencimentos", ...events, "END:VCALENDAR"].join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": "attachment; filename=\"vencimentos-credmaispay.ics\"", "Cache-Control": "no-store" } });
}
