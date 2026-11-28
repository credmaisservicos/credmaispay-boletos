-- requires: store-agenda.sql
-- Portfolio metrics follow the financial capability in the selected unit.
select set_config('request.headers', jsonb_build_object('x-active-store',current_setting('qa.ag.store'))::text,true);
select set_config('request.jwt.claims', jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.cashier'),'aal','aal2')::text,true);
set local role authenticated;
do $$ begin
  if not (public.store_portfolio_health(30) ? 'open_cents') then raise exception 'cashier could not read own portfolio'; end if;
  perform set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.ag.other_store'))::text,true);
  begin perform public.store_portfolio_health(30); raise exception 'cashier read another unit portfolio';
  exception when insufficient_privilege then null; end;
  perform set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.ag.store'))::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',current_setting('qa.ag.seller'),'aal','aal2')::text,true);
  begin perform public.store_portfolio_health(30); raise exception 'seller read a financial portfolio';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
