import { textPdf } from "@/lib/pdf";
import { apiGuidePdfContent } from "@/lib/store/api-guide";
import { API_VERSION } from "@/lib/store/api-openapi";

export const dynamic = "force-static";

export function GET() {
  const bytes = textPdf({ title: "Guia da API CredMaisPay", ...apiGuidePdfContent(), footer: `API CredMaisPay ${API_VERSION}`, layout: "contract" });
  return new Response(Buffer.from(bytes), { headers: { "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="credmaispay-api-${API_VERSION}.pdf"`, "Cache-Control": "public, max-age=300" } });
}
