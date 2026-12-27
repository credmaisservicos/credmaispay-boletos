import { customerToken, loadCustomerOverview, openItems } from "@/lib/customer/session";

const money = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(cents) / 100);
const escape = (text: string) => text.replace(/[\\;,]/g, (char) => `\\${char}`).replace(/\n/g, "\\n");

/** Calendar file (.ics) with every open due date, with a reminder the day before. */
export async function GET() {
  const backendURL = process.env.GO_BACKEND_INTERNAL_URL?.trim();
  const token = await customerToken();
  if (backendURL && token) {
    try {
      const base = new URL(backendURL);
      if (["http:", "https:"].includes(base.protocol) && !base.username && !base.password && !base.search && !base.hash) {
        const result = await fetch(new URL("/api/cliente/calendario", base), {
          headers: { authorization: `Bearer ${token}` },
          cache: "no-store",
          redirect: "manual",
          signal: AbortSignal.timeout(5_000),
        });
        const contentType = result.headers.get("content-type") ?? "";
        if ((result.status === 200 && contentType.toLowerCase().startsWith("text/calendar"))
          || (result.status === 401 && contentType.toLowerCase().startsWith("text/plain"))) {
          const headers = new Headers();
          for (const name of ["content-type", "content-disposition", "cache-control"]) {
            const value = result.headers.get(name);
            if (value) headers.set(name, value);
          }
          return new Response(await result.arrayBuffer(), { status: result.status, headers });
        }
      }
    } catch {
      // The existing Next path remains the recovery path while Go is being rolled out.
    }
  }
  const overview = await loadCustomerOverview();
  if (!overview) return new Response("Entre no app para baixar o calendário.", { status: 401 });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const base = process.env.STORE_HOST ? `https://${process.env.STORE_HOST}` : "";
  const events = openItems(overview).filter((item) => !item.late && item.label !== "Entrada").map((item) => {
    const date = item.due_on.replace(/-/g, "");
    return ["BEGIN:VEVENT", `UID:${item.key}@credmaispay`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${date}`, `SUMMARY:${escape(`Vencimento CredCompras: ${money(item.amount_cents)}`)}`,
      `DESCRIPTION:${escape(`${item.label} · ${item.purchase.product}. Pague pelo app: ${base}/cliente`)}`, "BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", "DESCRIPTION:Parcela vence amanhã", "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  const body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//CredCompras//Crediario//PT", "CALSCALE:GREGORIAN", "X-WR-CALNAME:CredCompras - vencimentos", ...events, "END:VCALENDAR"].join("\r\n");
  return new Response(body, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": "attachment; filename=\"vencimentos-credcompras.ics\"", "Cache-Control": "no-store" } });
}
