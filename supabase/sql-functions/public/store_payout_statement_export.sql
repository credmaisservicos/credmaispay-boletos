CREATE OR REPLACE FUNCTION public.store_payout_statement_export(p_query text, p_statuses text[], p_source text, p_from date, p_to date, p_basis text, p_late boolean, p_at timestamp with time zone, p_before_at timestamp with time zone, p_before_id uuid, p_manifest boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_at timestamptz:=coalesce(p_at,now());
begin
  if p_manifest is null or (p_manifest and (p_before_at is not null or p_before_id is not null)) then
    raise exception 'invalid payout export cursor' using errcode='22023';
  end if;
  if p_manifest then
    return (
      select jsonb_build_object('at',v_at,'count',count(*),'amount_cents',coalesce(sum(r.amount_cents),0),
        'digest',encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to((to_jsonb(r)-'customer_id')::text,'UTF8')),'hex'),'' order by r.created_at desc,r.id desc),''),'UTF8')),'hex'))
      from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,true,v_at,null,null) r
    );
  end if;
  return (
    select jsonb_build_object('at',v_at,'rows',coalesce(jsonb_agg(jsonb_build_object(
      'row',to_jsonb(r)-'customer_id','digest',encode(sha256(convert_to((to_jsonb(r)-'customer_id')::text,'UTF8')),'hex')) order by r.created_at desc,r.id desc),'[]'::jsonb))
    from (select * from private.store_payout_statement_rows(p_query,p_statuses,p_source,p_from,p_to,p_basis,p_late,true,v_at,p_before_at,p_before_id)
      order by created_at desc,id desc limit 1000) r
  );
end;
$$;
