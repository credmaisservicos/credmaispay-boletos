CREATE OR REPLACE FUNCTION public.dismiss_similar_customers(p_reason text, p_match_key text, p_undo boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_reason not in ('telefone', 'nome') or char_length(coalesce(p_match_key, '')) not between 1 and 300 then
    raise exception 'invalid group' using errcode = '22023';
  end if;
  if p_undo then
    delete from public.similar_customer_dismissals where reason = p_reason and match_key = p_match_key;
  else
    insert into public.similar_customer_dismissals (reason, match_key, dismissed_by)
    values (p_reason, p_match_key, (select auth.uid()))
    on conflict do nothing;
  end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), case when p_undo then 'customers.similar_restored' else 'customers.similar_dismissed' end,
    jsonb_build_object('reason', p_reason));
end;
$$;
