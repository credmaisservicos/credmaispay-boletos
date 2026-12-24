CREATE OR REPLACE FUNCTION public.pending_store_pix_changes(p_page integer DEFAULT 0) RETURNS TABLE(id uuid, store_id uuid, store_name text, requested_at timestamp with time zone, status text, key_type text, previous_mask text, requested_mask text, hold_until timestamp with time zone, requested_by_me boolean, email_status text, whatsapp_status text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select c.id,c.store_id,s.name,c.requested_at,private.store_pix_change_status(c),c.pix_key_type,c.previous_mask,'••••'||right(c.pix_key,4),
    private.store_pix_change_hold_until(c.id),exists(select 1 from private.dual_approvals q where q.action='store_pix_change'
      and q.object_id=c.id and q.approved_at is null and q.invalidated_at is null and q.requested_by=(select auth.uid())),
    case when e.status='sending' and e.claimed_at<=now()-interval '5 minutes' then 'unknown' else e.status end,
    case when w.status='sending' and w.claimed_at<=now()-interval '5 minutes' then 'unknown' else w.status end
  from private.store_pix_changes c join public.stores s on s.id=c.store_id
  left join private.store_pix_change_notices e on e.request_id=c.id and e.channel='email'
  left join private.store_pix_change_notices w on w.request_id=c.id and w.channel='whatsapp'
  where c.activated_at is null and c.contested_at is null and (select private.operator_can('finance'))
  order by c.requested_at,c.id limit 41 offset least(greatest(coalesce(p_page,0),0),100000)*40;
$$;
