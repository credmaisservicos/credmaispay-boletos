-- The immutable-contract trigger returns NEW for DELETE, silently skipping deletion of pending rows.
-- Regenerate in place; the conflict predicate and immutable trigger both preserve an accepted document.
create or replace function public.regenerate_sale_contract(p_sale_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_render record;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  if not found or v_sale.status = 'cancelled' then raise exception 'sale not active' using errcode = '22023'; end if;
  if exists(select 1 from public.sale_contracts where sale_id = p_sale_id and status = 'accepted') then
    raise exception 'contract already accepted' using errcode = '22023';
  end if;
  select * into v_render from private.render_contract(p_sale_id);
  if v_render.body is null then raise exception 'no template' using errcode = '22023'; end if;
  insert into public.sale_contracts as existing (store_id, sale_id, template_version, body, body_sha256)
  values(v_sale.store_id, v_sale.id, v_render.version, v_render.body, encode(extensions.digest(v_render.body, 'sha256'), 'hex'))
  on conflict (sale_id) do update
    set template_version = excluded.template_version, body = excluded.body, body_sha256 = excluded.body_sha256
    where existing.status = 'pending';
  if not found then raise exception 'contract not pending' using errcode = '22023'; end if;
  insert into public.audit_events(store_id,application_id,actor_id,event_type,details)
  values(v_sale.store_id,v_sale.application_id,(select auth.uid()),'contract.regenerated',
    jsonb_build_object('sale_id',v_sale.id,'version',v_render.version,'sha256',encode(extensions.digest(v_render.body,'sha256'),'hex')));
end; $$;
