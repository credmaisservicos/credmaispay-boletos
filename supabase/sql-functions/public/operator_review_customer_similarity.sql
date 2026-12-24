CREATE OR REPLACE FUNCTION public.operator_review_customer_similarity(p_group_id uuid, p_revision uuid, p_undo boolean DEFAULT false) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_group record;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  perform 1 from private.customer_similarity_groups g where g.id=p_group_id for update;
  select * into v_group from private.customer_similarity_ready_groups where id=p_group_id;
  if not found or v_group.revision is distinct from p_revision or p_undo is null then return false; end if;
  if p_undo then
    delete from private.customer_similarity_dismissals d where d.reason=v_group.reason and d.digest=v_group.digest;
    if not found then return true; end if;
    delete from public.similar_customer_dismissals d where d.reason=v_group.reason and
      private.customer_similarity_digest(d.reason,case when d.reason='telefone' then private.customer_similarity_phone(d.match_key)
        else regexp_replace(lower(btrim(d.match_key)),'[[:space:]]+',' ','g') end)=v_group.digest;
  else
    insert into private.customer_similarity_dismissals as d(reason,digest,people_proof,dismissed_by)
    values(v_group.reason,v_group.digest,v_group.people_proof,(select auth.uid()))
    on conflict(reason,digest) do update set people_proof=excluded.people_proof,dismissed_by=excluded.dismissed_by,created_at=now()
      where d.people_proof is not null and d.people_proof is distinct from excluded.people_proof;
    if not found then return true; end if;
  end if;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),case when p_undo then 'customers.similar_restored' else 'customers.similar_dismissed' end,
    jsonb_build_object('group_id',p_group_id,'reason',v_group.reason));
  return true;
end $$;
