CREATE OR REPLACE FUNCTION public.store_agenda_contact_history(p_kind text, p_id uuid, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v jsonb:=private.store_agenda_context(p_kind,p_id);v_result jsonb;
begin
 if p_page is null or p_page not between 1 and 1000000 then raise exception 'invalid page' using errcode='22023';end if;
 with visible as materialized (
  select c.id,c.result,c.previous_on,c.next_on,c.created_at,coalesce(m.display_name,'Usuário da loja') responsible_name
  from public.store_agenda_contacts c left join public.user_memberships m on m.user_id=c.actor_id
  where c.store_id=(v->>'store_id')::uuid and
   ((p_kind='aftersale' and c.sale_id=(v->>'sale_id')::uuid) or (p_kind<>'aftersale' and c.source_kind=p_kind and c.source_id=p_id))
 ), page as(select * from visible order by created_at desc,id desc limit 25 offset (p_page-1)*25)
 select jsonb_build_object('count',(select count(*) from visible),'items',coalesce((select jsonb_agg(to_jsonb(p) order by created_at desc,id desc) from page p),'[]'::jsonb)) into v_result;
 return v_result;
end$$;
