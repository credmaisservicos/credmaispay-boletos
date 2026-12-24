CREATE OR REPLACE FUNCTION public.claim_store_pix_change_notice(p_id uuid, p_channel text, p_claim uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_change private.store_pix_changes; v_notice private.store_pix_change_notices; v_store public.stores;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if p_claim is null or p_channel is null or p_channel not in ('email','whatsapp') then raise exception 'invalid notice claim' using errcode='22023'; end if;
  select s.* into v_store from public.stores s join private.store_pix_changes c on c.store_id=s.id where c.id=p_id for share of s;
  select * into v_change from private.store_pix_changes where id=p_id and contested_at is null and activated_at is null
    and approval_id is not null for update;
  if not found or v_change.store_snapshot_sha256 is distinct from private.store_pix_change_snapshot(v_store) then return null; end if;
  update private.store_pix_change_notices set status='unknown',claim_id=null,claimed_at=null
  where request_id=p_id and channel=p_channel and status='sending' and claimed_at<=now()-interval '5 minutes';
  update private.store_pix_change_notices set status='sending',claim_id=p_claim,claimed_at=now()
  where request_id=p_id and channel=p_channel and status in ('pending','failed') returning * into v_notice;
  if not found then return null; end if;
  return jsonb_build_object('channel',v_notice.channel,'recipient',v_notice.recipient,'store_name',v_store.name,
    'key_type',v_change.pix_key_type,'key_mask','••••'||right(v_change.pix_key,4));
end;
$$;
