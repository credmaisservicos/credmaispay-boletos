CREATE OR REPLACE FUNCTION public.identity_capture_info(p_token_hash text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.application_identity_checks; v_store text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v from public.application_identity_checks where token_hash = p_token_hash;
  if not found then return null; end if;
  if v.status = 'pending' and v.expires_at <= now() then
    update public.application_identity_checks set status = 'expired', finished_at = now(), lease_expires_at = null where id = v.id returning * into v;
  elsif v.status = 'processing' and coalesce(v.lease_expires_at, '-infinity'::timestamptz) <= now()
    and (v.attempts >= 3 or v.expires_at <= now()) then
    update public.application_identity_checks set status = case when expires_at <= now() then 'expired' else 'inconclusive' end,
      finished_at = now(), lease_expires_at = null, result = jsonb_build_object('reason', 'servico_indisponivel')
    where id = v.id returning * into v;
  end if;
  select name into v_store from public.stores where id = v.store_id;
  return jsonb_build_object('state', case
      when v.status = 'pending' and v.expires_at > now() then 'open'
      when v.status = 'processing' and coalesce(v.lease_expires_at, '-infinity'::timestamptz) <= now() and v.attempts < 3 and v.expires_at > now() then 'open'
      when v.status = 'processing' then 'processing' else 'closed' end,
    'expires_at', v.expires_at, 'store_name', v_store);
end; $$;
