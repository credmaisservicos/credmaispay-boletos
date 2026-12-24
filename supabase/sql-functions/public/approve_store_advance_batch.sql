CREATE OR REPLACE FUNCTION public.approve_store_advance_batch(p_items jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_item record; v_count integer;
begin
  if not (select private.operator_can('finance')) then raise exception 'finance access required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'invalid batch' using errcode='22023'; end if;
  v_count:=jsonb_array_length(p_items);
  if v_count not between 1 and 6 or not (
    select count(distinct payout_id)=v_count and count(distinct approval_id)=v_count
    from jsonb_to_recordset(p_items) as item(payout_id uuid,approval_id uuid)
  ) then raise exception 'invalid batch' using errcode='22023'; end if;

  -- All overlapping batches take locks in the same order. Any stale or ineligible item rolls back every write.
  for v_item in select * from jsonb_to_recordset(p_items) as item(payout_id uuid,approval_id uuid) order by payout_id loop
    begin
      if private.apply_store_advance_approval(v_item.payout_id,v_item.approval_id) is distinct from 'approved' then
        raise exception 'advance approval changed' using errcode='P0J18';
      end if;
    exception when invalid_parameter_value then
      raise exception 'advance approval changed' using errcode='P0J18';
    end;
  end loop;
  return v_count;
end;
$$;
