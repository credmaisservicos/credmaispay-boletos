// Every result the *_accept_contract_with_evidence RPCs return before their update: the PDF path was never stored.
const REJECTIONS = new Set(["consent_required", "invalid_evidence", "invalid_link", "invalid_session", "no_contract", "already_accepted", "text_changed", "name_mismatch", "not_found", "not_verified"]);

/** True only for an explicit business rejection; errors, exceptions and unknown or missing results may have committed. */
export function contractRejected(result: unknown) {
  return typeof result === "string" && REJECTIONS.has(result);
}
