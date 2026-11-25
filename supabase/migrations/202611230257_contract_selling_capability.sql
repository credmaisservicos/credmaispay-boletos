-- Contract content and customer portal links expose customer and sale details.
-- Require the selling capability at the database boundary for store staff.
drop policy sale_contracts_read on public.sale_contracts;
create policy sale_contracts_read on public.sale_contracts for select to authenticated
  using ((select private.is_operator())
    or (store_id = (select private.current_store_id())
      and (select private.store_can('vender'))
      and (select private.can_see_sale(sale_id))));

create or replace function public.audit_sale_contract_access(p_sale_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales;
begin
  if (select auth.uid()) is null then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  if not (select private.is_operator()) and not coalesce((select private.store_can('vender')), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not coalesce((select private.can_see_sale(p_sale_id)), false) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or not exists(select 1 from public.sale_contracts c where c.sale_id = p_sale_id) then
    raise exception 'contract not found' using errcode = 'P0002';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'contract.accessed', jsonb_build_object('sale_id', v_sale.id));
end; $$;
revoke all on function public.audit_sale_contract_access(uuid) from public, anon;
grant execute on function public.audit_sale_contract_access(uuid) to authenticated;

create or replace function public.create_portal_link(p_sale_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_token text; v_last_due date;
begin
  if not (select private.is_operator()) and not coalesce((select private.store_can('vender')), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  select * into v_sale from public.sales where id = p_sale_id for update;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not coalesce((select private.can_see_sale(p_sale_id)), false) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not (select private.is_operator()) and private.store_is_blocked(v_sale.store_id) then
    raise exception 'store blocked' using errcode = '42501';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale cancelled' using errcode = '22023'; end if;
  if exists(select 1 from public.customer_portal_links l where l.sale_id = v_sale.id and l.revoked_at is null
    and l.expires_at > now() and l.created_at > now() - interval '1 minute') then
    raise exception 'portal_link_recently_created' using errcode = '55P03';
  end if;

  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  select max(due_on) into v_last_due from public.installments where sale_id = v_sale.id;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  insert into public.customer_portal_links (store_id, sale_id, token_hash, created_by, expires_at)
  values (v_sale.store_id, v_sale.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()),
    greatest(coalesce(v_last_due, current_date)::timestamptz + interval '120 days', now() + interval '30 days'));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_created', jsonb_build_object('sale_id', v_sale.id));
  return v_token;
end; $$;
revoke all on function public.create_portal_link(uuid) from public, anon;
grant execute on function public.create_portal_link(uuid) to authenticated;
