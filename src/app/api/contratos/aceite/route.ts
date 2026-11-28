import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { BodyTooLargeError, readBoundedJson } from "@/lib/http/bounded-body";
import { contractPdfResponse, contractRejected, reconcileContractPdfAcceptance, reserveContractPdf } from "@/lib/contracts/pdf";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { issueEntryCharge } from "@/lib/bank/entry-charge";
import { contractIdentityChallenge } from "@/lib/identity/contract-capture";

export async function POST(request: Request) {
  let body: { token?: string; full_name?: string; sha256?: string; accepted?: boolean };
  try { body = await readBoundedJson(request, 8_192) as typeof body; }
  catch (error) { return NextResponse.json({ result: error instanceof BodyTooLargeError ? "too_large" : "invalid" }, { status: error instanceof BodyTooLargeError ? 413 : 400 }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return NextResponse.json({ result: "invalid" }, { status: 400 });
  if (body.accepted !== true) return NextResponse.json({ result: "consent_required" }, { status: 400 });
  if (typeof body.token !== "string" || typeof body.sha256 !== "string" || typeof body.full_name !== "string"
    || !/^[A-Za-z0-9_-]{43}$/.test(body.token) || !/^[0-9a-f]{64}$/.test(body.sha256) || body.full_name.trim().length < 5) {
    return NextResponse.json({ result: "invalid" }, { status: 400 });
  }
  const admin = createSupabaseAdminClient();
  if (!admin) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  const { data: contract, error: readError } = await admin.rpc("portal_contract", { p_token: body.token });
  if (readError) return NextResponse.json({ result: "unavailable" }, { status: 503 });
  if (!contract) return NextResponse.json({ result: "no_contract" }, { status: 404 });
  const current = contract as { sale_id: string; body: string; sha256: string; version: number; status: string; accepted_at: string | null; identity_required?: boolean };
  const accepted = async () => NextResponse.json({ result: "accepted", entry_charge: await issueEntryCharge(admin, current.sale_id, "customer_pix", true) });
  if (current.status === "accepted") return accepted();
  if (current.status !== "pending" || current.sha256 !== body.sha256) return NextResponse.json({ result: "text_changed" }, { status: 409 });
  const identityChallenge = current.identity_required ? contractIdentityChallenge(request, body.token!) : null;
  if (current.identity_required && !identityChallenge) return NextResponse.json({ result: "identity_required" }, { status: 409 });
  const reservation = await reserveContractPdf(admin, current.sale_id, current.sha256);
  if (reservation.status === "accepted") return accepted();
  if (reservation.status !== "ready") {
    return NextResponse.json({ result: reservation.status }, { status: reservation.status === "unavailable" ? 503 : 409 });
  }
  try {
    const acceptedAt = new Date().toISOString();
    const acceptedName = String(body.full_name).trim().slice(0, 180);
    const pdf = contractPdfResponse({ body: current.body, body_sha256: current.sha256, template_version: current.version, status: "accepted", accepted_at: acceptedAt, accepted_name: acceptedName }, "contrato.pdf");
    const pdfBytes = new Uint8Array(await pdf.arrayBuffer());
    const pdfSha256 = createHash("sha256").update(pdfBytes).digest("hex");
    const pdfPath = `${current.sale_id}/${randomUUID()}.pdf`;
    const { error: uploadError } = await admin.storage.from("sale-contracts").upload(pdfPath, pdfBytes, { contentType: "application/pdf", upsert: false, metadata: { sha256: pdfSha256 } });
    if (uploadError) return NextResponse.json({ result: "unavailable" }, { status: 503 });
    const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-real-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
    const accept = () => admin.rpc(identityChallenge ? "portal_accept_contract_with_identity" : "portal_accept_contract_with_evidence", {
      p_token: body.token, p_full_name: acceptedName, p_sha256: current.sha256, p_accepted: true, p_accepted_at: acceptedAt,
      p_pdf_sha256: pdfSha256, p_pdf_path: pdfPath, p_ip: ip.slice(0, 100), p_user_agent: (request.headers.get("user-agent") ?? "").slice(0, 400),
      ...(identityChallenge ? { p_identity_challenge: identityChallenge } : {}),
    });
    const reconcile = (rejected = false) => reconcileContractPdfAcceptance(admin, current.sale_id, pdfPath, () => admin.storage.from("sale-contracts").remove([pdfPath]), rejected);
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
    return NextResponse.json({ result: data ?? "error" });
  } finally {
    await reservation.release();
  }
}
