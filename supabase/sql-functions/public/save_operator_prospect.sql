CREATE OR REPLACE FUNCTION public.save_operator_prospect(p_id uuid, p_name text, p_contact text, p_owner uuid, p_stage text, p_next date, p_notes text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; begin
 if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
 -- Only administrators hold the commercial capability; assigning a lead cannot expand another role.
 perform 1 from public.user_memberships where user_id=p_owner and active and role='operator' and operator_role='admin' for share;
 if not found then raise exception 'active commercial owner required' using errcode='22023'; end if;
 if p_id is null then
  insert into public.operator_prospects(name,contact,owner_id,stage,next_contact_on,notes,created_by,updated_by)
  values(trim(p_name),trim(p_contact),p_owner,p_stage,p_next,coalesce(trim(p_notes),''),auth.uid(),auth.uid()) returning id into v_id;
 else
  update public.operator_prospects set name=trim(p_name),contact=trim(p_contact),owner_id=p_owner,stage=p_stage,next_contact_on=p_next,notes=coalesce(trim(p_notes),''),updated_by=auth.uid(),updated_at=now()
  where id=p_id returning id into v_id;
  if v_id is null then raise exception 'prospect not found' using errcode='22023'; end if;
 end if;
 insert into public.audit_events(store_id,actor_id,event_type,details) values(null,auth.uid(),'operator.prospect_saved',jsonb_build_object('prospect_id',v_id,'stage',p_stage,'owner_id',p_owner));
 return v_id;
end $$;
