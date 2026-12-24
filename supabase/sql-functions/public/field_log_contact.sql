CREATE OR REPLACE FUNCTION public.field_log_contact(p_id uuid, p_kind text, p_result text, p_return date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_row public.field_opportunities;
begin
 select * into v_row from public.field_opportunities where id=p_id for update;
 if not found or not private.field_module_access(v_row.team_id,v_row.owner_id) then raise exception 'opportunity unavailable' using errcode='42501';end if;
 if p_return is not null and p_return not between '2020-01-01' and '2099-12-31' then raise exception 'invalid date' using errcode='22023';end if;
 insert into public.field_contact_events(opportunity_id,actor_id,kind,result) values(p_id,(select auth.uid()),p_kind,trim(p_result));
 update public.field_opportunities set return_on=p_return,stage=case when stage='new' then 'contacted' else stage end,updated_at=now() where id=p_id;
end $$;
