import { getAccessContext } from "@/lib/auth/access";
import { BureauError, getBureauPdf } from "@/lib/bureau/ecredpro";

/**
 * Provider PDF of a consultation, streamed through the server. The row is read with the user session, so RLS limits
 * it to the own store (or operators); the provider key never reaches the browser.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Consulta não encontrada.", { status: 404 });
  const context = await getAccessContext();
  if (!context?.membership?.active) return new Response("Acesso necessário.", { status: 401 });
  const { data: row } = await context.client.from("bureau_consultations").select("provider_id, provider_ref, status, document").eq("id", id).maybeSingle();
  const providerId = row?.provider_id ?? row?.provider_ref;
  if (!providerId || row?.status !== "concluido") return new Response("Consulta não encontrada.", { status: 404 });
  try {
    const pdf = await getBureauPdf(providerId);
    return new Response(pdf.body, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="consulta-${String(row?.document ?? "").slice(-4)}.pdf"`,
      "Cache-Control": "no-store, private",
    } });
  } catch (caught) {
    const busy = caught instanceof BureauError && caught.status === 429;
    return new Response(busy ? "Birô ocupado. Tente em instantes." : "PDF indisponível no momento.", { status: busy ? 429 : 502 });
  }
}
