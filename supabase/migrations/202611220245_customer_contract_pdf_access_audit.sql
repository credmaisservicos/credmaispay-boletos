-- Customer PDF reads use a server-side capability and leave the same audit trail as staff downloads.
create function public.audit_customer_contract_access(p_token text, p_sale_id uuid, p_channel text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_sale public.sales;
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' or p_channel is null or p_channel not in ('customer_session', 'portal_link') then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;

  if p_channel = 'customer_session' then
    v_cpf := private.customer_session_cpf(p_token);
    if v_cpf is null then raise exception 'contract not found' using errcode = 'P0002'; end if;
    select s.* into v_sale from public.sales s
      join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id
      join public.sale_contracts sc on sc.sale_id = s.id
      where s.id = p_sale_id and c.cpf = v_cpf and sc.status <> 'cancelled';
  else
    select s.* into v_sale from public.customer_portal_links l
      join public.sales s on s.id = l.sale_id
      join public.sale_contracts sc on sc.sale_id = s.id
      where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
        and l.sale_id = p_sale_id and l.revoked_at is null and l.expires_at > now() and sc.status <> 'cancelled';
  end if;

  if not found then raise exception 'contract not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'contract.accessed',
    jsonb_build_object('sale_id', v_sale.id, 'audience', 'customer', 'channel', p_channel));
end;
$$;
revoke all on function public.audit_customer_contract_access(text, uuid, text) from public, anon, authenticated;
grant execute on function public.audit_customer_contract_access(text, uuid, text) to service_role;

notify pgrst, 'reload schema';
