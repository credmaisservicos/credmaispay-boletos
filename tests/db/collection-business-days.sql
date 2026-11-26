update public.platform_settings set late_fee_bps=200,late_interest_monthly_bps=100 where singleton;
insert into public.holidays(day,name) values(date '2026-12-07','Feriado de teste após fim de semana')
on conflict(day) do nothing;
insert into public.holidays(day,name) values(date '2026-12-25','Natal')
on conflict(day) do nothing;

do $$
begin
  if private.late_charges_cents(100000,date '2026-12-05',date '2026-12-08') is distinct from 0 then
    raise exception 'multa cobrada antes do primeiro dia útil';
  end if;
  if private.late_charges_cents(100000,date '2026-12-05',date '2026-12-09') is distinct from 2033 then
    raise exception 'juros devem contar do dia seguinte ao vencimento efetivo';
  end if;
  if private.late_charges_cents(100000,date '2026-12-25',date '2026-12-28') is distinct from 0 then
    raise exception 'feriado nacional seguido de fim de semana cobrado com multa';
  end if;
  if private.late_charges_cents(100000,date '2026-12-03',date '2026-12-04') is distinct from 2033 then
    raise exception 'vencimento em dia útil perdeu a regra vigente';
  end if;
end;
$$;
