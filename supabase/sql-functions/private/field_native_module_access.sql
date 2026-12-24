CREATE OR REPLACE FUNCTION private.field_native_module_access(p_pre uuid, p_application uuid, p_agent uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select case when exists(select 1 from public.field_opportunities o where (p_pre is not null and o.pre_application_id=p_pre) or (p_application is not null and exists(select 1 from public.field_opportunity_applications l where l.application_id=p_application and l.opportunity_id=o.id)))
 then exists(select 1 from public.field_opportunities o where ((p_pre is not null and o.pre_application_id=p_pre) or (p_application is not null and exists(select 1 from public.field_opportunity_applications l where l.application_id=p_application and l.opportunity_id=o.id))) and private.field_module_access(o.team_id,o.owner_id))
 else private.field_can_see(p_agent) end
$$;
