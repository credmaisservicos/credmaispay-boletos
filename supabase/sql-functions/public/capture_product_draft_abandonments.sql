CREATE OR REPLACE FUNCTION public.capture_product_draft_abandonments() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_now timestamptz:=clock_timestamp();
  v_application uuid;
  v_count integer:=0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if not exists(select 1 from private.product_draft_deadlines where due_at<=v_now) then return 0; end if;
  perform 1 from public.feature_flags f where f.key='metricas_de_uso' for share;
  v_now:=clock_timestamp();
  -- Submissions already own the application row. Do not wait on one with the flag locked.
  for v_application in
    select a.id from private.product_draft_deadlines d
    join public.applications a on a.id=d.application_id and a.store_id=d.store_id
    where d.due_at<=v_now order by d.due_at,d.application_id limit 500 for update of a skip locked
  loop
    if private.resolve_product_draft_deadline(v_application,v_now) then v_count:=v_count+1; end if;
  end loop;
  return v_count;
end;
$$;
