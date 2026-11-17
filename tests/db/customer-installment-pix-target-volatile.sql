-- Run after all migrations in the isolated Supabase test database; the runner wraps this file in a transaction.
do $$
declare
  volatility "char";
begin
  select p.provolatile into volatility
  from pg_catalog.pg_proc p
  where p.oid = 'public.customer_installment_pix_target(text,uuid,integer)'::regprocedure;

  if volatility <> 'v' then
    raise exception 'customer installment Pix target must be volatile so PostgREST can refresh the session';
  end if;
end;
$$;
