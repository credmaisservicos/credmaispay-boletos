import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { contractPdfResponse, reconcileContractPdfAcceptance } from "@/lib/contracts/pdf";
import { issueEntryCharge } from "@/lib/bank/entry-charge";

/**
 * Contract acceptance inside the customer app. The database checks the session, the text hash and
 * the full name; the server forwards the customer's IP (Cloudflare header) and browser as evidence.
 */
export async function POST(request: Request) {
  const token = await customerToken();
  if (!token) return NextResponse.json({ result: "invalid_session" }, { status: 401 });
  let body: { accepted?: boolean; sale_id?: string; full_name?: string; sha256?: string };
  try { body = await readBoundedJson(request, 8_192) as typeof body; }
  catch (error) { return NextResponse.json({ result: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  if (body.accepted !== true) return NextResponse.json({ result: "consent_required" }, { status: 400 });
  if (!/^[0-9a-f-]{36}$/i.test(body.sale_id ?? "")) return NextResponse.json({ result: "no_contract" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  const { data: contract, error: contractError } = await admin.rpc("customer_contract", { p_token: token, p_sale_id: body.sale_id });
  if (contractError) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  if (!contract) return NextResponse.json({ result: "no_contract" }, { status: 404 });
  const current = contract as { body: string; sha256: string; version: number; status: string; accepted_at: string | null; accepted_name: string | null; accepted_pdf_sha256: string | null };
  if (current.status === "accepted") {
    await issueEntryCharge(admin, body.sale_id!).catch(() => undefined);
    return NextResponse.json({ result: "accepted" });
  }
  if (current.status !== "pending" || body.sha256 !== current.sha256) return NextResponse.json({ result: "text_changed" }, { status: 409 });
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? request.headers.get("x-real-ip") ?? "";
  const acceptedAt = new Date().toISOString();
  const acceptedName = String(body.full_name ?? "").trim().slice(0, 180);
  const pdf = contractPdfResponse({ body: current.body, body_sha256: current.sha256, template_version: current.version, status: "accepted", accepted_at: acceptedAt, accepted_name: acceptedName }, "contrato.pdf");
  const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
  const pdfSha256 = createHash("sha256").update(pdfBytes).digest("hex");
  const pdfPath = `${body.sale_id}/${randomUUID()}.pdf`;
  const { error: uploadError } = await admin.storage.from("sale-contracts").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: false, metadata: { sha256: pdfSha256 } });
  if (uploadError) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  const accept = () => admin.rpc("customer_accept_contract_with_evidence", {
    p_token: token, p_sale_id: body.sale_id, p_full_name: acceptedName, p_sha256: current.sha256, p_ip: ip.slice(0, 100),
    p_user_agent: (request.headers.get("user-agent") ?? "").slice(0, 400), p_accepted: true, p_accepted_at: acceptedAt, p_pdf_sha256: pdfSha256, p_pdf_path: pdfPath,
  });
  const reconcile = () => reconcileContractPdfAcceptance(admin, body.sale_id!, pdfPath, () => admin.storage.from("sale-contracts").remove([pdfPath]));
  const issueEntry = () => issueEntryCharge(admin, body.sale_id!).catch(() => undefined);
  let result: Awaited<ReturnType<typeof accept>>;
  try { result = await accept(); }
  catch {
    const committed = await reconcile();
    if (committed) await issueEntry();
    return NextResponse.json({ result: committed ? "accepted" : "unavailable" }, { status: committed ? 200 : 503 });
  }
  const { data, error } = result;
  if (error) {
    const committed = await reconcile();
    if (committed) await issueEntry();
    return NextResponse.json({ result: committed ? "accepted" : "unavailable" }, { status: committed ? 200 : 503 });
  }
  if (data !== "accepted" && await reconcile()) {
    await issueEntry();
    return NextResponse.json({ result: "accepted" });
  }
  if (data === "accepted" || data === "already_accepted") {
    await issueEntry();
    return NextResponse.json({ result: "accepted" });
  }
  return NextResponse.json({ result: data ?? "error" });
}
