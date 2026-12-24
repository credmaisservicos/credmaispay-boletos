CREATE OR REPLACE FUNCTION public.activate_store_pix_change(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store public.stores;
  v_change private.store_pix_changes;
  v_hold_until timestamptz;
  v_store_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select store_id into v_store_id from private.store_pix_changes where id=p_id;
  if not found then return 'changed'; end if;
  -- Follow the FK lock order used by new terms and pilot rows before locking the affected stores.
  lock table public.store_terms_pilot,public.store_terms_acceptances in share mode;
  perform 1 from public.stores where id=v_store_id for update;
  perform 1 from public.stores where parent_store_id=v_store_id order by id for update;
  select * into v_store from public.stores where id=v_store_id;
  select * into v_change from private.store_pix_changes where id=p_id and contested_at is null and activated_at is null
    and approval_id is not null for update;
  if not found or v_change.store_snapshot_sha256 is distinct from private.store_pix_change_snapshot(v_store) then return 'changed'; end if;
  v_hold_until:=private.store_pix_change_hold_until(p_id);
  if v_hold_until is null then return 'notices_pending'; end if;
  if v_hold_until>now() then return 'contest_period'; end if;
  if private.store_pix_protected_terms(v_store.id) then return 'protected_terms'; end if;
  if v_change.checked_at is null or (v_change.pix_key_type not in ('CPF','CNPJ') and v_change.checked_at<now()-interval '5 minutes') then
    return 'ownership_pending';
  end if;
  if exists(select 1 from public.stores s where (s.id=v_store.id or s.parent_store_id=v_store.id) and (
    exists(select 1 from public.store_payouts p where p.store_id=s.id and p.status in ('pending','processing'))
    or exists(select 1 from public.store_payout_batches b where b.store_id=s.id and b.status in ('pending','processing'))
    or exists(select 1 from public.asaas_operations o where o.store_id=s.id and o.kind='transfer' and o.state in ('creating','uncertain'))
  )) then return 'transfer_in_progress'; end if;
  update public.stores set payout_method='pix',payout_destination=v_change.pix_key,payout_pix_key_type=v_change.pix_key_type
  where id=v_store.id;
  update private.store_pix_changes set activated_at=now() where id=p_id;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store.id,(select auth.uid()),'store.pix_change_activated',jsonb_build_object('request_id',p_id,'approval_id',v_change.approval_id,
    'pix_key_type',v_change.pix_key_type,'hold_until',v_hold_until));
  return 'activated';
end;
$$;
