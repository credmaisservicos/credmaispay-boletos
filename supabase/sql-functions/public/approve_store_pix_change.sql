CREATE OR REPLACE FUNCTION public.approve_store_pix_change(p_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store public.stores;
  v_change private.store_pix_changes;
  v_pending private.dual_approvals;
  v_actor uuid:=(select auth.uid());
  v_snapshot jsonb;
  v_result text;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select s.* into v_store from public.stores s join private.store_pix_changes c on c.store_id=s.id where c.id=p_id for update of s;
  select * into v_change from private.store_pix_changes where id=p_id and contested_at is null and activated_at is null for update;
  if not found or v_change.store_snapshot_sha256 is distinct from private.store_pix_change_snapshot(v_store) then return 'changed'; end if;
  if v_change.approval_id is not null then return 'changed'; end if;
  if private.store_pix_protected_terms(v_store.id) then return 'protected_terms'; end if;
  if v_change.checked_at is null or (v_change.pix_key_type not in ('CPF','CNPJ') and v_change.checked_at<now()-interval '5 minutes') then
    return 'ownership_pending';
  end if;
  v_snapshot:=jsonb_build_object('store_snapshot',v_change.store_snapshot_sha256,'pix_key_type',v_change.pix_key_type,
    'pix_key_sha256',encode(extensions.digest(v_change.pix_key,'sha256'),'hex'));
  select * into v_pending from private.dual_approvals where action='store_pix_change' and object_id=p_id
    and approved_at is null and invalidated_at is null for update;
  if not found then
    insert into private.dual_approvals(action,object_id,store_id,amount_cents,snapshot_sha256,requested_by,review_details)
    values('store_pix_change',p_id,v_store.id,0,encode(extensions.digest(v_snapshot::text,'sha256'),'hex'),v_actor,v_snapshot)
    returning * into v_pending;
    insert into public.audit_events(store_id,actor_id,event_type,details)
    values(v_store.id,v_actor,'finance.dual_approval_requested',jsonb_build_object('request_id',v_pending.id,'action','store_pix_change','object_id',p_id));
    return 'awaiting_second';
  end if;
  v_result:=private.review_dual_approval('store_pix_change',p_id,v_store.id,0,v_snapshot,v_pending.id);
  if v_result<>'approved' then return v_result; end if;
  update private.store_pix_changes set approval_id=v_pending.id where id=p_id;
  insert into private.store_pix_change_notices(request_id,channel,recipient) values
    (p_id,'email',lower(btrim(v_store.responsible_email))),
    (p_id,'whatsapp',regexp_replace(v_store.responsible_phone,'[^0-9]','','g'));
  return 'notices_pending';
end;
$$;
