-- requires: audit-fixes.sql
-- Annualization has no fixed rate ceiling, even for short terms.
do $$
declare
  v_sale uuid;
  v_expected numeric;
  v_rate numeric;
  v_body text;
  v_case record;
begin
  for v_case in select * from (values (1150::bigint, 7), (2000::bigint, 1), (1100::bigint, 365)) as x(amount_cents, days) loop
    v_sale := gen_random_uuid();
    perform pg_temp.mk_sale(v_sale, gen_random_uuid(), current_setting('qa.fix.admin')::uuid,
      0, v_case.amount_cents, (now() at time zone 'America/Sao_Paulo')::date + v_case.days);
    v_expected := power(v_case.amount_cents / 1000.0, 365.0 / v_case.days) - 1;
    v_rate := private.cet_annual_rate(v_sale);
    if abs(v_rate - v_expected) / greatest(v_expected, 1) > 0.000000000001 then
      raise exception 'CET clipped or inaccurate: days %, expected %, got %', v_case.days, v_expected, v_rate;
    end if;
    if position('#' in private.rate_text(v_rate)) > 0 then raise exception 'rate formatter overflow'; end if;
    -- The shared fixture switches constraints to immediate; render after its installments exist.
    select c.body into v_body from private.render_contract(v_sale) c;
    if v_body is null or v_body not like '%CET): ' || private.rate_text(v_rate) || ' ao ano%' then
      raise exception 'contract CET differs from calculated rate';
    end if;
  end loop;

  v_sale := gen_random_uuid();
  perform pg_temp.mk_sale(v_sale, gen_random_uuid(), current_setting('qa.fix.admin')::uuid,
    0, 1000, (now() at time zone 'America/Sao_Paulo')::date + 30);
  if private.cet_annual_rate(v_sale) <> 0 then raise exception 'interest-free CET must be zero'; end if;
  if private.cet_annual_rate(gen_random_uuid()) is not null then raise exception 'missing sale CET must be null'; end if;
  if private.rate_text(0) <> '0,00%' or private.rate_text(0.10) <> '10,00%'
    or private.rate_text(40000000) <> '4000000000,00%' then raise exception 'rate text format'; end if;
end $$;
select 'QA_CET_RATE_PASS';
