CREATE OR REPLACE FUNCTION private.plan_store_customer_import_with_note_for_actor(p_store uuid, p_fields jsonb, p_mode text, p_actor uuid, p_can_read boolean, p_sees_all boolean, p_can_note boolean) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare v_plan jsonb:=private.plan_store_customer_import_for_actor(p_store,p_fields-'observation',p_mode,p_actor,p_can_read,p_sees_all);
  v_note text:=nullif(trim(p_fields->>'observation'),'');
begin
  if v_plan ? 'error' or not (p_fields ? 'observation') or jsonb_typeof(p_fields->'observation')='null' then return v_plan; end if;
  if jsonb_typeof(p_fields->'observation') is distinct from 'string' or length(v_note)>1000 then
    return '{"error":"invalid_observation"}';
  end if;
  if v_note is null then return v_plan; end if;
  if not p_can_note then
    return '{"error":"observation_access_required"}';
  end if;
  if exists(select 1 from public.store_customer_notes n where n.store_id=p_store and n.customer_id=(v_plan->>'target_id')::uuid
    and n.kind='nota' and trim(n.body)=v_note) then return v_plan; end if;
  return v_plan||jsonb_build_object('action',case when v_plan->>'action'='skip' then 'update' else v_plan->>'action' end,'observation',v_note);
end;
$$;
