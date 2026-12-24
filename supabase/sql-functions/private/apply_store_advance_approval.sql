CREATE OR REPLACE FUNCTION private.apply_store_advance_approval(p_payout_id uuid, p_expected_approval_id uuid) RETURNS text
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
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
