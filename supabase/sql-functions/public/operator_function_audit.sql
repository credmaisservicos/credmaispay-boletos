CREATE OR REPLACE FUNCTION public.operator_function_audit(p_page integer DEFAULT 1, p_application_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count bigint; v_page integer;
begin
  if not private.operator_function_can('audit_read') then raise exception 'audit access required' using errcode='42501'; end if;
  if p_application_id is not null then
    select count(*) into v_count from public.application_documents d where d.application_id=p_application_id and d.active and d.document_type<>'prescription';
    v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
    return jsonb_build_object('page',v_page,'count',v_count,'application',(
      select jsonb_build_object('id',a.id,'protocol',a.protocol,'name',c.full_name,'cpf',c.cpf)
      from public.applications a join public.customers c on c.id=a.customer_id and c.store_id=a.store_id where a.id=p_application_id
    ),'items',coalesce((select jsonb_agg(to_jsonb(d) order by d.created_at desc,d.id desc) from (
      select d.id,d.document_type,d.created_at,d.storage_removed_at is not null as removed
      from public.application_documents d where d.application_id=p_application_id and d.active and d.document_type<>'prescription'
      order by d.created_at desc,d.id desc offset (v_page-1)::bigint*25 limit 25
    ) d),'[]'::jsonb));
  end if;
  select count(*) into v_count from public.audit_events;
  v_page:=greatest(1,least(coalesce(p_page,1),greatest(1,ceil(v_count/25.0)::integer)));
  return jsonb_build_object('page',v_page,'count',v_count,'items',coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc,e.id desc) from (
    select e.id,e.event_type,e.created_at,e.application_id,s.name as store_name
    from public.audit_events e left join public.stores s on s.id=e.store_id
    order by e.created_at desc,e.id desc offset (v_page-1)::bigint*25 limit 25
  ) e),'[]'::jsonb));
end $$;
