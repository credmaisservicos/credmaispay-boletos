import { buildApiCollection } from "@/lib/store/api-guide";

export const dynamic = "force-static";

export function GET() {
  return Response.json(buildApiCollection(), { headers: { "Content-Disposition": 'attachment; filename="credmaispay-api-v1.postman_collection.json"',
    "Cache-Control": "public, max-age=300" } });
}
