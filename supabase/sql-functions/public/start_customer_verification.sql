CREATE OR REPLACE FUNCTION public.start_customer_verification(p_application_id uuid, p_channel text, p_hint text, p_code_hash text, p_user_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_app public.applications; v_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found or v_app.status not in ('approved', 'sale_completed') then raise exception 'application not approved' using errcode = '22023'; end if;
  if (select count(*) from public.customer_verifications where application_id = p_application_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too many codes' using errcode = '54000';
  end if;
  insert into public.customer_verifications (application_id, store_id, channel, destination_hint, code_hash, created_by)
  values (p_application_id, v_app.store_id, p_channel, left(p_hint, 80), p_code_hash, p_user_id) returning id into v_id;
  return v_id;
end; $$;
