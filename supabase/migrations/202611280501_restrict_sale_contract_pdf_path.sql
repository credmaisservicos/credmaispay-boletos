-- Contract downloads resolve the private object after the existing sale access audit.
revoke select on public.sale_contracts from public, anon, authenticated;
revoke select (accepted_pdf_path) on public.sale_contracts from public, anon, authenticated;
grant select (
  id, store_id, sale_id, template_version, body, body_sha256, status, created_at, accepted_at, accepted_name,
  accepted_ip, accepted_user_agent, accepted_sha256, accepted_pdf_sha256, accepted_channel,
  identity_required, identity_verification_id
) on public.sale_contracts to authenticated;
