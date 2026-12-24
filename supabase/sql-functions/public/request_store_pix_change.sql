CREATE OR REPLACE FUNCTION public.request_store_pix_change(p_key_type text, p_key text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_store public.stores;
  v_document text;
  v_request uuid;
  v_key text:=btrim(p_key);
begin
  if not (select private.is_store_admin()) then raise exception 'store administrator required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  select * into v_store from public.stores where id=(select private.current_store_id()) and parent_store_id is null and active for update;
  if not found then return 'parent_required'; end if;
  if v_store.payout_destination is null then return 'missing_account'; end if;
  if v_key is null or length(v_key) not between 1 and 140 or not coalesce(
    case p_key_type
      when 'CPF' then v_key ~ '^\d{11}$' and private.valid_cpf(v_key)
      when 'CNPJ' then v_key ~ '^[A-Z0-9]{12}[0-9]{2}$' and private.valid_cnpj(v_key)
      when 'EMAIL' then v_key=lower(v_key) and v_key ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
      when 'PHONE' then v_key ~ '^[0-9]{11}$'
      when 'RANDOM' then v_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      else false end,false) then return 'invalid_key'; end if;
  if (v_store.payout_method,v_store.payout_pix_key_type,v_store.payout_destination)=('pix',p_key_type,v_key) then return 'unchanged'; end if;
  v_document:=private.store_pix_holder_document(v_store);
  if not coalesce(case v_store.person_type when 'pf' then private.valid_cpf(v_document)
    when 'pj' then private.valid_cnpj(v_document) else false end,false) then return 'missing_identity'; end if;
  if (p_key_type='CPF' and (v_store.person_type<>'pf' or v_key<>v_document))
    or (p_key_type='CNPJ' and (v_store.person_type<>'pj' or v_key<>v_document)) then return 'owner_mismatch'; end if;
  if not coalesce(btrim(v_store.responsible_email) ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$',false)
    or not coalesce(regexp_replace(v_store.responsible_phone,'[^0-9]','','g') ~ '^[0-9]{10,11}$',false)
    then return 'missing_contacts'; end if;
  insert into private.store_pix_changes(store_id,requested_by,pix_key_type,pix_key,previous_mask,store_snapshot_sha256,checked_at)
  values(v_store.id,(select auth.uid()),p_key_type,v_key,'••••'||right(v_store.payout_destination,4),
    private.store_pix_change_snapshot(v_store),case when p_key_type in ('CPF','CNPJ') then now() end)
  on conflict(store_id) where activated_at is null and contested_at is null do nothing returning id into v_request;
  if v_request is null then return 'pending_exists'; end if;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store.id,(select auth.uid()),'store.pix_change_requested',jsonb_build_object('request_id',v_request,'pix_key_type',p_key_type));
  return 'requested';
end;
$_$;
