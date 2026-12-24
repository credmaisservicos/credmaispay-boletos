CREATE OR REPLACE FUNCTION private.resolve_product_draft_deadline(p_application uuid, p_finished timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
declare v_draft private.product_draft_deadlines;
begin
  delete from private.product_draft_deadlines d where d.application_id=p_application returning d.* into v_draft;
  if not found or p_finished<v_draft.due_at then return false; end if;
  if v_draft.due_at<((date_trunc('month',p_finished at time zone 'UTC')-interval '12 months') at time zone 'UTC') then
    return false;
  end if;
  insert into private.product_events(occurred_at,event,panel,store_id,actor_role,properties)
  values(v_draft.due_at,'application.abandoned','loja',v_draft.store_id,'system','{}'::jsonb);
  return true;
end;
$$;
