import { buildApiOpenApi } from "@/lib/store/api-openapi";

export const dynamic = "force-static";

export function GET() {
  return Response.json(buildApiOpenApi(), { headers: { "Cache-Control": "public, max-age=300" } });
}
