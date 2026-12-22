import { NextResponse } from "next/server";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { bearerMatches } from "@/lib/security/secret";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { evolutionCollectionInboundConfig, parseEvolutionCollectionReply } from "@/lib/whatsapp/collection-inbound";

const logPersistenceFailure = (code: string) => console.error(JSON.stringify({ level: 50, msg: "Evolution collection reply persistence failed", code }));

export async function POST(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  const config = evolutionCollectionInboundConfig();
  if (!config) return NextResponse.json({ error: "not_found" }, { status: 404, headers });
  const authorization = request.headers.get("authorization");
  if (!authorization || !/^Bearer /i.test(authorization) || !bearerMatches(authorization, config.token)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers });
  }
  let body: unknown;
  try { body = await readBoundedJson(request, 16_384); }
  catch (error) {
    return NextResponse.json({ error: "invalid_event" }, { status: error instanceof BodyTooLargeError ? 413 : 400, headers });
  }
  const reply = parseEvolutionCollectionReply(body, config.instances);
  if (reply) {
    const admin = createSupabaseAdminClient();
    if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503, headers });
    try {
      const { error } = await admin.rpc("process_evolution_collection_reply", reply);
      if (error) {
        logPersistenceFailure(error.code ?? "unknown");
        return NextResponse.json({ error: "unavailable" }, { status: 503, headers });
      }
    } catch (error) {
      logPersistenceFailure(error instanceof Error ? error.name : "unknown");
      return NextResponse.json({ error: "unavailable" }, { status: 503, headers });
    }
  }
  return NextResponse.json({ ok: true }, { headers });
}
