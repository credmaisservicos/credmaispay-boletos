-- Keep ambiguous authorization requests attached to the sale after the short payment claim expires.
alter table public.asaas_operations drop constraint if exists asaas_operations_kind_check;
alter table public.asaas_operations add constraint asaas_operations_kind_check check (kind in ('charge','transfer','authorization'));

create or replace function public.reserve_entry_payment(p_sale_id uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_auth public.pix_automatic_authorizations;
  v_operation public.asaas_operations;
  v_reservation uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_method not in ('customer_pix','card','store_pix','pix_auto') then raise exception 'invalid entry method' using errcode='22023'; end if;
  select * into v_sale from public.sales where id=p_sale_id for update;
  if not found or v_sale.status<>'active' or v_sale.entry_status<>'pending' or v_sale.entry_cents<=0
    or not private.sale_contract_payment_allowed(v_sale.id) then
    return jsonb_build_object('unavailable',true);
  end if;

  delete from public.sale_payment_creations where sale_id=v_sale.id and expires_at<=now();
  select * into v_auth from public.pix_automatic_authorizations
    where sale_id=v_sale.id and status in ('created','active') order by created_at desc limit 1 for update;
  if found then
    if p_method='pix_auto' and (v_auth.status='active' or v_auth.expires_at>now()) then return jsonb_build_object('active',true); end if;
    if p_method<>'pix_auto' and v_auth.status='active' then return jsonb_build_object('active_authorization',true); end if;
  end if;

  select * into v_operation from public.asaas_operations
    where kind='authorization' and target_reference='pix-auto-entry:'||v_sale.id::text
      and state in ('creating','created','uncertain') order by created_at desc limit 1 for update;
  if found and (v_auth.id is null or v_operation.state in ('creating','uncertain')) then
    return jsonb_build_object('authorization_pending',true,'operation_id',v_operation.id,'operation_state',v_operation.state,
      'operation_remote_id',v_operation.remote_id,'contract_id',v_operation.external_reference,'customer_id',v_operation.customer_id,
      'operation_created_at',v_operation.created_at,'authorization_id',v_auth.id,'authorization_status',v_auth.status);
  end if;

  if exists(select 1 from public.sale_payment_creations where sale_id=v_sale.id) then return jsonb_build_object('busy',true); end if;
  if p_method<>'pix_auto' and v_auth.id is null and v_sale.entry_charge_id is not null
    and v_sale.entry_charge_expires_at>now() and coalesce(v_sale.entry_charge_method,'customer_pix')=p_method then
    return jsonb_build_object('active',true);
  end if;
  insert into public.sale_payment_creations(sale_id,kind,expires_at)
  values(v_sale.id,'entry',now()+interval '10 minutes') returning reservation_id into v_reservation;
  return jsonb_build_object('reservation_id',v_reservation,'entry_charge_id',v_sale.entry_charge_id,
    'entry_charge_method',v_sale.entry_charge_method,'entry_charge_expires_at',v_sale.entry_charge_expires_at,
    'authorization_id',v_auth.id,'authorization_remote_id',v_auth.remote_id,'authorization_status',v_auth.status);
end;
$$;
revoke all on function public.reserve_entry_payment(uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_entry_payment(uuid,text) to service_role;

create function private.close_pix_auto_operation_for_terminal_authorization()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status in ('refused','cancelled','expired') and old.status is distinct from new.status then
    update public.asaas_operations set state='rejected',remote_id=null,
      result=result||jsonb_build_object('authorization_terminal_status',new.status),updated_at=now()
    where environment=new.environment and kind='authorization'
      and target_reference='pix-auto-entry:'||new.sale_id::text and state in ('creating','created','uncertain');
  end if;
  return new;
end;
$$;
revoke all on function private.close_pix_auto_operation_for_terminal_authorization() from public,anon,authenticated;
drop trigger if exists close_pix_auto_operation_for_terminal_authorization on public.pix_automatic_authorizations;
create trigger close_pix_auto_operation_for_terminal_authorization
after update of status on public.pix_automatic_authorizations
for each row execute function private.close_pix_auto_operation_for_terminal_authorization();
