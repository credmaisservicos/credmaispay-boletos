do $$
declare
  v_index oid := to_regclass('public.installments_open_due_idx');
  v_predicate text;
begin
  select pg_get_expr(i.indpred,i.indrelid) into v_predicate from pg_index i
  where i.indexrelid=v_index and i.indrelid='public.installments'::regclass and i.indisvalid;
  if v_predicate is null or v_predicate not like '%agreement_id IS NULL%'
    or v_predicate not like '%''paid''%' or v_predicate not like '%''cancelled''%'
    or pg_get_indexdef(v_index,1,true) is distinct from 'due_on'
    or pg_get_indexdef(v_index,2,true) is distinct from 'id' then
    raise exception 'missing date-first index for open installments outside agreements';
  end if;
end;
$$;
