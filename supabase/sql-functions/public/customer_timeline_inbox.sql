CREATE OR REPLACE FUNCTION public.customer_timeline_inbox(p_token text, p_page integer DEFAULT 1, p_kind text DEFAULT ''::text, p_unread boolean DEFAULT false) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text:=private.customer_session_cpf(p_token);v_result jsonb;
begin
 if v_cpf is null then return null;end if;
 if p_kind is null or p_kind not in('','interesse','atendimento','renegociacao','pos_venda') or p_unread is null then return null;end if;
 with events as materialized (
  select e.*,case when legacy.event_key is not null then legacy.read_at else pref.read_at end read_at
  from private.customer_timeline_events(v_cpf) e
  left join public.customer_activity_preferences pref on pref.cpf=v_cpf and pref.event_key='timeline:'||e.id and pref.event_at=e.created_at
  left join public.customer_activity_preferences legacy on legacy.cpf=v_cpf and legacy.event_key='r-'||e.request_id
    and legacy.event_at=e.created_at and e.title='Resposta ao atendimento'
 ), filtered as materialized(select * from events where (p_kind='' or kind=p_kind) and (not p_unread or read_at is null)),
 page as(select * from filtered order by created_at desc,id desc limit 25 offset ((greatest(1,least(coalesce(p_page,1),1000000))::bigint-1)*25))
 select jsonb_build_object('count',(select count(*) from filtered),'unread_count',(select count(*) from events where read_at is null),
 'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end$$;
