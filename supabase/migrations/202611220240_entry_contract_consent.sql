-- Do not create or expose an entry payment until the sale contract is accepted.
alter function public.customer_overview(text) set schema private;
alter function private.customer_overview(text) rename to customer_overview_before_entry_contract_consent;
revoke all on function private.customer_overview_before_entry_contract_consent(text) from public, anon, authenticated, service_role;

create function public.customer_overview(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_purchase jsonb;
  v_purchases jsonb := '[]'::jsonb;
  v_sale_id uuid;
  v_ordinal bigint;
begin
  v_result := private.customer_overview_before_entry_contract_consent(p_token);
  if v_result is null then return null; end if;
  for v_purchase, v_ordinal in
    select value, ordinal from jsonb_array_elements(coalesce(v_result->'purchases', '[]'::jsonb)) with ordinality as purchases(value, ordinal)
  loop
    v_sale_id := (v_purchase->>'sale_id')::uuid;
    if not exists(select 1 from public.sale_contracts c where c.sale_id = v_sale_id and c.status = 'accepted') then
      v_purchase := jsonb_set(v_purchase, '{entry_pix}', 'null'::jsonb, true);
    end if;
    v_purchases := v_purchases || jsonb_build_array(v_purchase);
  end loop;
  return jsonb_set(v_result, '{purchases}', v_purchases, true);
end; $$;
revoke all on function public.customer_overview(text) from public;
grant execute on function public.customer_overview(text) to anon, authenticated;

alter function public.portal_view(text) set schema private;
alter function private.portal_view(text) rename to portal_view_before_entry_contract_consent;
revoke all on function private.portal_view_before_entry_contract_consent(text) from public, anon, authenticated, service_role;

create function public.portal_view(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_result jsonb;
  v_sale_id uuid;
begin
  v_result := private.portal_view_before_entry_contract_consent(p_token);
  if v_result is null then return null; end if;
  select l.sale_id into v_sale_id from public.customer_portal_links l
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and l.revoked_at is null and l.expires_at > now();
  if v_sale_id is null then return null; end if;
  if not exists(select 1 from public.sale_contracts c where c.sale_id = v_sale_id and c.status = 'accepted') then
    v_result := jsonb_set(v_result, '{entry_pix}', 'null'::jsonb, true);
    v_result := jsonb_set(v_result, '{entry_pix_expires_at}', 'null'::jsonb, true);
  end if;
  return v_result;
end; $$;
revoke all on function public.portal_view(text) from public;
grant execute on function public.portal_view(text) to anon, authenticated;

create or replace function public.reserve_entry_payment(p_sale_id uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_sale public.sales; v_auth public.pix_automatic_authorizations; v_reservation uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_method not in ('customer_pix', 'card', 'store_pix', 'pix_auto') then raise exception 'invalid entry method' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0
    or not exists(select 1 from public.sale_contracts c where c.sale_id=v_sale.id and c.status='accepted') then
    return jsonb_build_object('unavailable',true);
  end if;
  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  select * into v_auth from public.pix_automatic_authorizations
    where sale_id=v_sale.id and status in ('created','active') order by created_at desc limit 1 for update;
  if found then
    if p_method='pix_auto' and (v_auth.status='active' or v_auth.expires_at>now()) then return jsonb_build_object('active',true); end if;
    if p_method<>'pix_auto' and v_auth.status='active' then return jsonb_build_object('active_authorization',true); end if;
  end if;
  if p_method<>'pix_auto' and v_auth.id is null and v_sale.entry_charge_id is not null
    and v_sale.entry_charge_expires_at>now() and coalesce(v_sale.entry_charge_method,'customer_pix')=p_method then
    return jsonb_build_object('active',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'entry',now()+interval '10 minutes') returning reservation_id into v_reservation;
  return jsonb_build_object('reservation_id',v_reservation,'entry_charge_id',v_sale.entry_charge_id,
    'entry_charge_method',v_sale.entry_charge_method,'entry_charge_expires_at',v_sale.entry_charge_expires_at,'authorization_id',v_auth.id,
    'authorization_remote_id',v_auth.remote_id,'authorization_status',v_auth.status);
end;
$$;
revoke all on function public.reserve_entry_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_entry_payment(uuid,text) to service_role;
