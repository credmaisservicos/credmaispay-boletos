CREATE OR REPLACE FUNCTION public.manage_report_preset(p_action text, p_id uuid DEFAULT NULL::uuid, p_title text DEFAULT NULL::text, p_definition jsonb DEFAULT NULL::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; r public.operator_report_presets;
begin
  if not(select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtext('report_presets:'||(select auth.uid())::text));
  if p_action is null or p_action not in('save','rename','duplicate','delete') then raise exception 'invalid action' using errcode='22023'; end if;
  if p_action<>'delete' and length(trim(coalesce(p_title,''))) not between 2 and 80 then raise exception 'invalid title' using errcode='22023'; end if;
  if p_action<>'save' then
    select * into r from public.operator_report_presets where id=p_id and user_id=(select auth.uid()) for update;
    if not found then raise exception 'preset not found' using errcode='42501'; end if;
  end if;
  if p_action in('save','duplicate') then
    if (select count(*) from public.operator_report_presets where user_id=(select auth.uid()))>=100 then raise exception 'preset limit' using errcode='22023'; end if;
    insert into public.operator_report_presets(user_id,title,definition) values((select auth.uid()),trim(p_title),case when p_action='duplicate' then r.definition else p_definition end) returning id into v_id;
  elsif p_action='rename' then update public.operator_report_presets set title=trim(p_title) where id=r.id returning id into v_id;
  else delete from public.operator_report_presets where id=r.id returning id into v_id; end if;
  return v_id;
end $$;
