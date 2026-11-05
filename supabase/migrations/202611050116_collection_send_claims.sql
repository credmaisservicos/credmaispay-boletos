-- One collection message per sale, channel and day. The operator reserves the send here BEFORE messaging the customer,
-- so two operators (or a double click) cannot send the same WhatsApp twice, and a failure to record the contact afterwards
-- does not put the sale back in today's list for a second send. A send that reached no customer releases its reservation.
--
-- RLS is on with no policy on purpose: only the two security definer functions below touch this table.

create table if not exists public.collection_send_claims (
  sale_id uuid not null references public.sales (id) on delete cascade,
  day date not null,
  channel text not null check (channel in ('whatsapp', 'email')),
  created_at timestamptz not null default now(),
  primary key (sale_id, day, channel)
);
alter table public.collection_send_claims enable row level security;
revoke all on public.collection_send_claims from public, anon, authenticated;

create or replace function public.claim_collection_send(p_sale_id uuid, p_channels text[])
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_claimed text[] := '{}';
  v_channel text;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  delete from public.collection_send_claims where day < v_today - 7;
  foreach v_channel in array coalesce(p_channels, '{}') loop
    if v_channel in ('whatsapp', 'email') then
      insert into public.collection_send_claims (sale_id, day, channel) values (p_sale_id, v_today, v_channel) on conflict do nothing;
      if found then v_claimed := v_claimed || v_channel; end if;
    end if;
  end loop;
  return v_claimed;
end;
$$;

create or replace function public.release_collection_send(p_sale_id uuid, p_channels text[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  delete from public.collection_send_claims
  where sale_id = p_sale_id and day = (now() at time zone 'America/Sao_Paulo')::date and channel = any (coalesce(p_channels, '{}'));
end;
$$;

revoke all on function public.claim_collection_send(uuid, text[]) from public, anon;
revoke all on function public.release_collection_send(uuid, text[]) from public, anon;
grant execute on function public.claim_collection_send(uuid, text[]) to authenticated;
grant execute on function public.release_collection_send(uuid, text[]) to authenticated;
