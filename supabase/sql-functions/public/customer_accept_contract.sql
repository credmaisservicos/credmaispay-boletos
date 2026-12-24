CREATE OR REPLACE FUNCTION public.customer_accept_contract(p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text; v_contract public.sale_contracts; v_name text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_cpf := private.customer_session_cpf(p_token);
  if v_cpf is null then return 'invalid_session'; end if;
  select sc.* into v_contract from public.sale_contracts sc join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where sc.sale_id = p_sale_id and c.cpf = v_cpf for update of sc;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_name from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id where s.id = p_sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_name), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100), accepted_user_agent = left(p_user_agent, 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted', jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'channel', 'app')
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end; $$;
