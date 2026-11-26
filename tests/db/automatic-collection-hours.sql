do $$
begin
  if private.automatic_collection_open('2026-11-26 10:59:59+00'::timestamptz)
    or not private.automatic_collection_open('2026-11-26 11:00:00+00'::timestamptz)
    or not private.automatic_collection_open('2026-11-26 22:59:59+00'::timestamptz)
    or private.automatic_collection_open('2026-11-26 23:00:00+00'::timestamptz) then
    raise exception 'automatic collection must use 08:00 inclusive and 20:00 exclusive in Brasilia';
  end if;
end;
$$;

create or replace function private.automatic_collection_open(p_at timestamptz)
returns boolean language sql immutable strict set search_path='' as $$ select false $$;

select set_config('request.jwt.claims','{"role":"service_role"}',true);
set local role service_role;
do $$
begin
  if exists(select 1 from public.claim_due_notification_jobs(null,25,false))
    or exists(select 1 from public.claim_contract_deliveries(50)) then
    raise exception 'an out-of-window claim returned customer messages';
  end if;
end;
$$;
reset role;
