CREATE OR REPLACE FUNCTION public.save_operator_expense(p_id uuid, p_month date, p_category text, p_description text, p_amount bigint, p_status text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_id uuid; begin
 if not (select private.operator_can('finance')) then raise exception 'finance required' using errcode='42501'; end if;
 if p_id is null then
  insert into public.operator_expenses(competence,category,description,amount_cents,status,created_by,updated_by)
  values(p_month,p_category,trim(p_description),p_amount,p_status,auth.uid(),auth.uid()) returning id into v_id;
 else
  update public.operator_expenses set competence=p_month,category=p_category,description=trim(p_description),amount_cents=p_amount,status=p_status,updated_by=auth.uid(),updated_at=now()
  where id=p_id returning id into v_id;
  if v_id is null then raise exception 'expense not found' using errcode='22023'; end if;
 end if;
 insert into public.audit_events(store_id,actor_id,event_type,details) values(null,auth.uid(),'operator.expense_saved',jsonb_build_object('expense_id',v_id,'amount_cents',p_amount,'status',p_status));
 return v_id;
end $$;
