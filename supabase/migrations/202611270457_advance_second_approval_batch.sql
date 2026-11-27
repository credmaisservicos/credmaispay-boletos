-- The review and both approval paths use the same destination snapshot.
create function private.store_advance_snapshot(p_sale_id uuid,p_store public.stores)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('sale_id',p_sale_id,'method',(p_store).payout_method,
    'destination',(p_store).payout_destination,'key_type',(p_store).payout_pix_key_type);
$$;

create function private.apply_store_advance_approval(p_payout_id uuid,p_expected_approval_id uuid)
returns text language plpgsql set search_path='' as $$
declare v_payout public.store_payouts; v_sale public.sales; v_store public.stores; v_review text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select s.* into v_sale from public.store_payouts p join public.sales s on s.id=p.sale_id
    where p.id=p_payout_id and p.source='advance' for update of s;
  if not found then raise exception 'advance not awaiting approval' using errcode='22023'; end if;
  if v_sale.status not in ('active','paid') or (v_sale.entry_cents>0 and v_sale.entry_status is distinct from 'paid') then
    raise exception 'advance not eligible' using errcode='22023';
  end if;
  select * into v_payout from public.store_payouts
    where id=p_payout_id and source='advance' and status='awaiting_approval' for update;
  if not found then raise exception 'advance not awaiting approval' using errcode='22023'; end if;
  select * into strict v_store from public.stores where id=v_payout.store_id for share;

  if p_expected_approval_id is not null then
    -- A batch can only confirm this existing first approval, under the same sale, payout and store locks.
    if v_store.payout_method is null or nullif(btrim(v_store.payout_destination),'') is null then return 'changed'; end if;
    perform 1 from private.dual_approvals where id=p_expected_approval_id and action='advance'
      and object_id=v_payout.id and approved_at is null and invalidated_at is null for update;
    if not found then return 'changed'; end if;
  end if;
  v_review:=private.review_dual_approval('advance',v_payout.id,v_payout.store_id,v_payout.amount_cents,
    private.store_advance_snapshot(v_sale.id,v_store));
  if v_review<>'approved' then return v_review; end if;
  update public.store_payouts set status='pending',approved_at=now(),approved_by=(select auth.uid()) where id=v_payout.id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_payout.store_id,(select auth.uid()),'payout.advance_approved',
    jsonb_build_object('payout_id',v_payout.id,'sale_id',v_payout.sale_id,'amount_cents',v_payout.amount_cents));
  return 'approved';
end;
$$;

create or replace function public.approve_store_advance(p_payout_id uuid)
returns text language sql security definer set search_path='' as $$
  select private.apply_store_advance_approval(p_payout_id,null);
$$;

create function public.review_store_advance_batch(p_payout_ids uuid[])
returns table(payout_id uuid,approval_id uuid,store_id uuid,store_name text,amount_cents bigint,payout_method text,masked_destination text)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if p_payout_ids is null or cardinality(p_payout_ids) not between 1 and 6 then
    raise exception 'select up to six advances' using errcode='22023';
  end if;
  return query
    select p.id,q.id,s.id,s.name,p.amount_cents,s.payout_method,
      '••••'||case when length(btrim(s.payout_destination))>4 then right(btrim(s.payout_destination),4) else '' end
    from public.store_payouts p
    join public.stores s on s.id=p.store_id
    join private.dual_approvals q on q.object_id=p.id and q.action='advance'
    join public.user_memberships m on m.user_id=q.requested_by and m.active and m.role='operator' and m.operator_role in ('admin','finance')
    where p.id=any(p_payout_ids) and p.source='advance' and p.status='awaiting_approval'
      and s.payout_method in ('pix','transfer') and nullif(btrim(s.payout_destination),'') is not null
      and q.approved_at is null and q.invalidated_at is null and q.requested_by<>(select auth.uid())
      and q.store_id=p.store_id and q.amount_cents=p.amount_cents
      and q.snapshot_sha256=encode(extensions.digest(private.store_advance_snapshot(p.sale_id,s)::text,'sha256'),'hex')
    order by p.created_at,p.id;
end;
$$;

create function public.approve_store_advance_batch(p_items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare v_item record; v_count integer;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid batch' using errcode='22023'; end if;
  v_count:=jsonb_array_length(p_items);
  if v_count not between 1 and 6 or not (
    select count(distinct payout_id)=v_count and count(distinct approval_id)=v_count
    from jsonb_to_recordset(p_items) as item(payout_id uuid,approval_id uuid)
  ) then raise exception 'invalid batch' using errcode='22023'; end if;

  -- All overlapping batches take locks in the same order. Any stale or ineligible item rolls back every write.
  for v_item in select * from jsonb_to_recordset(p_items) as item(payout_id uuid,approval_id uuid) order by payout_id loop
    begin
      if private.apply_store_advance_approval(v_item.payout_id,v_item.approval_id) is distinct from 'approved' then
        raise exception 'advance approval changed' using errcode='P0J18';
      end if;
    exception when invalid_parameter_value then
      raise exception 'advance approval changed' using errcode='P0J18';
    end;
  end loop;
  return v_count;
end;
$$;

revoke all on function private.store_advance_snapshot(uuid,public.stores),private.apply_store_advance_approval(uuid,uuid),
  public.review_store_advance_batch(uuid[]),public.approve_store_advance_batch(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.review_store_advance_batch(uuid[]),public.approve_store_advance_batch(jsonb) to authenticated;
notify pgrst,'reload schema';
