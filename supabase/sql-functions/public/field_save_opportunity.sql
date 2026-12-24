CREATE OR REPLACE FUNCTION public.field_save_opportunity(p_id uuid, p_owner uuid, p_name text, p_phone text, p_store text, p_interest text, p_stage text, p_return date, p_notes text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_me public.field_agents; v_row public.field_opportunities; v_team uuid; v_id uuid;
begin
 select * into v_me from public.field_agents where user_id=(select private.current_field_agent()) for update;
 if not found then raise exception 'field agent required' using errcode='42501';end if;
 v_team:=coalesce(v_me.coordinator_id,v_me.user_id);
 if p_id is not null then
  select * into v_row from public.field_opportunities where id=p_id for update;
  if not found or not private.field_module_access(v_row.team_id,v_row.owner_id) then raise exception 'opportunity unavailable' using errcode='42501';end if;
  v_team:=v_row.team_id;
 end if;
 if p_owner is null or (v_me.kind<>'coordinator' and p_owner<>v_me.user_id) or not exists(
  select 1 from public.field_agents a join public.user_memberships m on m.user_id=a.user_id and m.role='field_agent' and m.active
  where a.user_id=p_owner and a.active and coalesce(a.coordinator_id,a.user_id)=v_team) then raise exception 'own active team required' using errcode='42501';end if;
 if not exists(select 1 from public.stores where slug=p_store and active) or p_stage is null or p_stage not in('new','contacted','interested','closed','lost')
  or (p_return is not null and p_return not between '2020-01-01' and '2099-12-31') then raise exception 'invalid opportunity' using errcode='22023';end if;
 if v_row.pre_application_id is not null and p_store is distinct from v_row.store_slug then raise exception 'linked form ownership is fixed' using errcode='22023';end if;
 if p_id is null then
  insert into public.field_opportunities(team_id,owner_id,full_name,phone,store_slug,interest,stage,return_on,notes)
  values(v_team,p_owner,trim(p_name),p_phone,p_store,trim(p_interest),p_stage,p_return,coalesce(p_notes,'')) returning id into v_id;
 else
  update public.field_opportunities set owner_id=p_owner,full_name=trim(p_name),phone=p_phone,store_slug=p_store,interest=trim(p_interest),stage=p_stage,return_on=p_return,notes=coalesce(p_notes,''),updated_at=now() where id=p_id returning id into v_id;
 end if;
 return v_id;
end $$;
