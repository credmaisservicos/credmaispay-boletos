CREATE OR REPLACE FUNCTION public.operator_customer_similarity_groups(p_page integer DEFAULT 1, p_dismissed boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count bigint; v_page integer; v_items jsonb;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit permission required' using errcode='42501'; end if;
  select count(*) into v_count from private.customer_similarity_ready_groups g
  where (g.dismissed_at is not null)=coalesce(p_dismissed,false);
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/20.0)::integer)));
  select coalesce(jsonb_agg(to_jsonb(x) order by x.reason,x.id),'[]'::jsonb) into v_items from (
    select g.id,g.reason,g.people,g.dismissed_at from private.customer_similarity_ready_groups g
    where (g.dismissed_at is not null)=coalesce(p_dismissed,false)
    order by g.reason,g.id offset (v_page-1)::bigint*20 limit 20
  ) x;
  return jsonb_build_object('page',v_page,'count',v_count,'items',v_items,
    'pending',exists(select 1 from private.customer_similarity_refresh_queue));
end $$;
