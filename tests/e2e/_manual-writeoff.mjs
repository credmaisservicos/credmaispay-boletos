/** QA helper for manual write-offs without provider charges; provider effects stay in the application. */
export async function manualWriteoff(service, rpc, session, kind, id, fields) {
  const reserved = await service("POST", "/rest/v1/rpc/reserve_manual_writeoff_for_confirmation", {
    p_kind: kind, p_id: id, p_paid_on: fields.p_paid_on, p_received_cents: fields.p_received_cents ?? null,
  });
  const claim = reserved.data?.reservation_id;
  if (!reserved.ok || typeof claim !== "string") return reserved;
  const release = () => service("POST", "/rest/v1/rpc/release_sale_payment_creation", { p_reservation_id: claim });
  if ((reserved.data.charge_ids ?? []).length || (reserved.data.authorizations ?? []).length) {
    await release();
    return { ok: false, status: 409, data: {
      code: "external_cancellation_required",
      charge_count: (reserved.data.charge_ids ?? []).length,
      authorization_count: (reserved.data.authorizations ?? []).length,
    } };
  }
  const authorized = await rpc(session, "authorize_manual_payment_writeoff", {
    p_reservation_id: claim, p_paid_on: fields.p_paid_on, p_received_cents: fields.p_received_cents ?? null,
  });
  if (!authorized.ok) {
    await release();
    return authorized;
  }
  const invalidated = await service("POST", "/rest/v1/rpc/invalidate_manual_payment_pix", { p_reservation_id: claim });
  if (!invalidated.ok) {
    await release();
    return invalidated;
  }
  const procedure = kind === "entry" ? "mark_entry_paid" : "mark_installment_paid";
  const result = await rpc(session, procedure, { ...fields, p_reservation_id: claim });
  if (!result.ok) await release();
  return result;
}
