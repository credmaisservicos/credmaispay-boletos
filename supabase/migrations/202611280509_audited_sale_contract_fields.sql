-- Read the sale document through the same capability, active unit and audit as the PDF.
create function public.read_audited_sale_contract(p_sale_id uuid)
returns table (
  status text, template_version integer, body text, body_sha256 text, created_at timestamptz,
  accepted_at timestamptz, accepted_name text, accepted_ip text, accepted_user_agent text,
  accepted_pdf_sha256 text, accepted_channel text
)
language plpgsql security definer set search_path = '' as $$
declare
  v_operator boolean;
begin
  perform public.audit_sale_contract_access(p_sale_id);
  v_operator := private.is_operator();
  return query
    select c.status, c.template_version, c.body, c.body_sha256, c.created_at,
      c.accepted_at, c.accepted_name, case when v_operator then c.accepted_ip end,
      case when v_operator then c.accepted_user_agent end,
      c.accepted_pdf_sha256, c.accepted_channel
    from public.sale_contracts c where c.sale_id = p_sale_id;
end;
$$;
revoke all on function public.read_audited_sale_contract(uuid) from public, anon, authenticated, service_role;
grant execute on function public.read_audited_sale_contract(uuid) to authenticated;
