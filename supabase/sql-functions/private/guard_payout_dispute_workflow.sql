CREATE OR REPLACE FUNCTION private.guard_payout_dispute_workflow() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if old.payout_dispute_expected_cents is null then return new; end if;
  if (select auth.role())='authenticated' and (select private.is_operator()) and not (select private.operator_can('finance')) then
    raise exception 'finance access required for the dispute' using errcode='42501';
  end if;
  if (new.payout_id,new.payout_dispute_expected_cents) is distinct from (old.payout_id,old.payout_dispute_expected_cents) then
    raise exception 'payout dispute evidence is immutable' using errcode='22023';
  end if;
  if new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null and not exists(
    select 1 from public.user_memberships m where m.user_id=new.assignee_id and m.active and m.role='operator'
      and m.operator_role in ('admin','finance')
  ) then raise exception 'the dispute assignee must have finance access' using errcode='42501'; end if;
  return new;
end;
$$;
