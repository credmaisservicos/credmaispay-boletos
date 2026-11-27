-- Keep one delivery per sale, channel and current link. Reissuing a link starts a distinct delivery.
alter table public.operational_deliveries
  drop constraint operational_deliveries_kind_check,
  drop constraint operational_deliveries_check,
  add constraint operational_deliveries_kind_check check (kind in ('promise', 'contract', 'monthly', 'welcome')),
  add constraint operational_deliveries_check check (
    (kind in ('promise', 'contract', 'welcome') and reference_id is not null and scope is null and report_month is null)
    or (kind = 'monthly' and reference_id is null and scope is not null and scope ~ '^(store:[0-9a-f-]{36}|operator)$' and report_month is not null)
  );

create or replace function private.accept_operational_delivery(p_delivery public.operational_deliveries)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_delivery.kind = 'promise' then
    update public.collection_contacts set promise_reminded_at = now() where id = p_delivery.reference_id and promise_reminded_at is null;
  elsif p_delivery.kind = 'contract' then
    insert into public.contract_reminders(id,sale_id) values(p_delivery.id,p_delivery.reference_id) on conflict(id) do nothing;
  elsif p_delivery.kind = 'monthly' then
    insert into public.monthly_reports_sent(scope,month) values(p_delivery.scope,p_delivery.report_month) on conflict do nothing;
  end if;
end;
$$;

create function public.claim_sale_link_delivery(p_sale_id uuid, p_channel text, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_link uuid; v_key text; v_delivery public.operational_deliveries;
begin
  if p_channel is null or p_channel not in ('email', 'whatsapp') or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid welcome delivery' using errcode = '22023';
  end if;
  if v_store is null or not (select private.store_can('propostas_aceite')) or not (select private.can_see_sale(p_sale_id))
    or private.store_is_blocked(v_store) then raise exception 'access denied' using errcode = '42501'; end if;
  select l.id into v_link from public.customer_portal_links l
  join public.sales s on s.id = l.sale_id and s.store_id = l.store_id and s.status = 'active'
  join public.sale_contracts c on c.sale_id = s.id and c.status = 'pending'
  where l.store_id = v_store and l.sale_id = p_sale_id and l.token_hash = p_token_hash
    and l.revoked_at is null and l.expires_at > now();
  if not found then return jsonb_build_object('status', 'closed'); end if;
  v_key := 'welcome:' || p_sale_id || ':' || p_channel || ':' || v_link;
  v_delivery := private.reserve_operational_delivery('welcome', v_key, p_sale_id, v_store);
  if v_delivery.id is not null then
    return jsonb_build_object('status', 'reserved', 'delivery_id', v_delivery.id, 'delivery_token', v_delivery.claim_token);
  end if;
  select * into v_delivery from public.operational_deliveries where delivery_key = v_key;
  return jsonb_build_object('status', v_delivery.status);
end;
$$;
revoke all on function public.claim_sale_link_delivery(uuid, text, text) from public, anon, service_role;
grant execute on function public.claim_sale_link_delivery(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
