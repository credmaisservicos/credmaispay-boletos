import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { customerToken } from "@/lib/customer/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { contractPdfResponse, contractRejected, reconcileContractPdfAcceptance, reserveContractPdf } from "@/lib/contracts/pdf";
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
  if (!body || typeof body !== "object" || Array.isArray(body) || [body.full_name, body.sha256].some(value => value !== undefined && typeof value !== "string")) {
    return NextResponse.json({ result: "invalid" }, { status: 400 });
  }
  if (body.accepted !== true) return NextResponse.json({ result: "consent_required" }, { status: 400 });
  if (typeof body.sale_id !== "string" || !/^[0-9a-f-]{36}$/i.test(body.sale_id)) return NextResponse.json({ result: "no_contract" }, { status: 400 });
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  const { data: contract, error: contractError } = await admin.rpc("customer_contract", { p_token: token, p_sale_id: body.sale_id });
  if (contractError) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  if (!contract) return NextResponse.json({ result: "no_contract" }, { status: 404 });
  const current = contract as { body: string; sha256: string; version: number; status: string; needs_recent_auth: boolean };
  const accepted = async () => NextResponse.json({ result: "accepted", entry_charge: await issueEntryCharge(admin, body.sale_id!, "customer_pix", true) });
  if (current.status === "accepted") return accepted();
  if (current.status !== "pending" || body.sha256 !== current.sha256) return NextResponse.json({ result: "text_changed" }, { status: 409 });
  if (current.needs_recent_auth) return NextResponse.json({ result: "recent_auth_required" }, { status: 403 });
  const reservation = await reserveContractPdf(admin, body.sale_id!, current.sha256);
  if (reservation.status === "accepted") return accepted();
  if (reservation.status !== "ready") {
    return NextResponse.json({ result: reservation.status }, { status: reservation.status === "unavailable" ? 503 : 409 });
  }
  try {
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
    const reconcile = (rejected = false) => reconcileContractPdfAcceptance(admin, body.sale_id!, pdfPath, () => admin.storage.from("sale-contracts").remove([pdfPath]), rejected);
    let result: Awaited<ReturnType<typeof accept>>;
    try { result = await accept(); }
    catch {
      const committed = await reconcile();
      return committed ? accepted() : NextResponse.json({ result: "unavailable" }, { status: 503 });
    }
    const { data, error } = result;
    if (error) {
      const committed = await reconcile();
      if (committed) return accepted();
      if (error.code === "P0I01") return NextResponse.json({ result: "identity_required" }, { status: 409 });
      return NextResponse.json({ result: "unavailable" }, { status: 503 });
    }
    if (data === "accepted") return accepted();
    if (await reconcile(contractRejected(data)) || data === "already_accepted") return accepted();
    if (data === "recent_auth_required") return NextResponse.json({ result: data }, { status: 403 });
    return NextResponse.json({ result: data ?? "error" });
  } finally {
    await reservation.release();
  }
}
