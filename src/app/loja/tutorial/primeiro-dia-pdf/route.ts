import { getAccessContext } from "@/lib/auth/access";
import { textPdf } from "@/lib/pdf";
import { findGuide } from "@/lib/store/tutorial";

export async function GET() {
  const context = await getAccessContext();
  const member = context?.membership;
  const headers = { "Cache-Control": "no-store" };
  if (!member?.active || !member.store_id || (member.role !== "store_admin" && member.role !== "store_staff")) {
    return new Response("Acesso negado.", { status: 403, headers });
  }
  const guide = findGuide("primeiro-dia");
  if (!guide) return new Response("Roteiro indisponível.", { status: 503, headers });
  const body = [guide.summary, ...guide.steps.map((step, index) => `${index + 1}. ${step}`), ...guide.notes].join("\n\n");
  const bytes = textPdf({ title: guide.title, body, footer: "CredCompras · Guia da loja", layout: "contract" });
  return new Response(Buffer.from(bytes), { headers: { ...headers, "Content-Type": "application/pdf",
    "Content-Disposition": "attachment; filename=\"roteiro-primeiro-dia-credmaispay.pdf\"" } });
}
