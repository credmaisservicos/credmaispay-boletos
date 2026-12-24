CREATE OR REPLACE FUNCTION public.store_pix_change_status() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('parent_required',s.parent_store_id is not null,'has_account',s.payout_destination is not null,'id',c.id,
    'status',case when c.id is not null then private.store_pix_change_status(c) end,
    'key_type',c.pix_key_type,'requested_mask','••••'||right(c.pix_key,4),
    'hold_until',private.store_pix_change_hold_until(c.id))
  from public.stores s left join lateral (
    select c.* from private.store_pix_changes c where c.store_id=s.id
    order by c.requested_at desc,c.id desc limit 1
  ) c on true
  where s.id=(select private.current_store_id()) and s.active and (select private.is_store_admin());
$$;
