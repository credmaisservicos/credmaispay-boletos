-- Customer portal: a secret link per sale lets the end customer see the carnet, boletos (second
-- copy), digitable lines, the entry Pix and the updated amount of overdue installments, without an
-- account. Only the SHA-256 of the token is stored; links expire and can be revoked. The public
-- read goes through portal_view (anon), which returns only what the customer needs (first name,
-- no CPF or address).

create table public.customer_portal_links (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null references public.sales(id),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  view_count integer not null default 0
);
create index customer_portal_links_sale on public.customer_portal_links (sale_id);
alter table public.customer_portal_links enable row level security;
revoke all on public.customer_portal_links from anon, authenticated;
grant select on public.customer_portal_links to authenticated;
create policy customer_portal_links_read on public.customer_portal_links for select to authenticated
  using ((select private.is_operator()) or store_id = (select private.current_store_id()));

-- Creates a new link for the sale (previous active links are revoked) and returns the token once.
create function public.create_portal_link(p_sale_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_token text;
  v_last_due date;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or v_sale.store_id = (select private.current_store_id())) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if not (select private.is_operator()) and private.store_is_blocked(v_sale.store_id) then
    raise exception 'store blocked' using errcode = '42501';
  end if;
  if v_sale.status = 'cancelled' then raise exception 'sale cancelled' using errcode = '22023'; end if;

  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  select max(due_on) into v_last_due from public.installments where sale_id = v_sale.id;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  insert into public.customer_portal_links (store_id, sale_id, token_hash, created_by, expires_at)
  values (v_sale.store_id, v_sale.id, encode(extensions.digest(v_token, 'sha256'), 'hex'), (select auth.uid()),
    greatest(coalesce(v_last_due, current_date)::timestamptz + interval '120 days', now() + interval '30 days'));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_created', jsonb_build_object('sale_id', v_sale.id));
  return v_token;
end;
$$;

create function public.revoke_portal_links(p_sale_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sale public.sales;
  v_count integer;
begin
  select * into v_sale from public.sales where id = p_sale_id;
  if not found then raise exception 'sale not found' using errcode = 'P0002'; end if;
  if not ((select private.is_operator()) or v_sale.store_id = (select private.current_store_id())) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  update public.customer_portal_links set revoked_at = now() where sale_id = v_sale.id and revoked_at is null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_sale.store_id, v_sale.application_id, (select auth.uid()), 'portal.link_revoked', jsonb_build_object('sale_id', v_sale.id));
  end if;
  return v_count;
end;
$$;

-- Public read by token. Returns null for unknown, revoked or expired links.
create function public.portal_view(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.customer_portal_links;
  v_sale public.sales;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_sale from public.sales where id = v_link.sale_id;
  update public.customer_portal_links set last_viewed_at = now(), view_count = view_count + 1 where id = v_link.id;

  select jsonb_build_object(
    'customer_first_name', split_part(c.full_name, ' ', 1),
    'protocol', a.protocol,
    'description', a.sale_description,
    'store_name', st.name,
    'store_phone', st.phone,
    'sale_status', v_sale.status,
    'sale_amount_cents', v_sale.sale_amount_cents,
    'entry_cents', v_sale.entry_cents,
    'entry_status', v_sale.entry_status,
    'entry_paid_at', v_sale.entry_paid_at,
    'entry_pix', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_pix_copy_paste end,
    'entry_pix_expires_at', case when v_sale.entry_status = 'pending' and v_sale.entry_charge_expires_at > now() then v_sale.entry_charge_expires_at end,
    'installment_count', v_sale.installment_count,
    'payment_frequency', v_sale.payment_frequency,
    'late_fee_bps', s.late_fee_bps,
    'late_interest_monthly_bps', s.late_interest_monthly_bps,
    'beneficiary_legal_name', s.beneficiary_legal_name,
    'beneficiary_cnpj', s.beneficiary_cnpj,
    'support_phone', s.support_phone,
    'support_email', s.support_email,
    'today', v_today,
    'installments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'number', i.installment_number,
        'due_on', i.due_on,
        'amount_cents', i.amount_cents,
        'status', i.status,
        'paid_at', i.paid_at,
        'boleto_url', case when i.status not in ('paid', 'cancelled') then i.boleto_url end,
        'digitable_line', case when i.status not in ('paid', 'cancelled') then i.digitable_line end,
        'updated_cents', case when i.status not in ('paid', 'cancelled') and i.due_on < v_today
          then i.amount_cents + private.late_charges_cents(i.amount_cents, i.due_on, v_today) end
      ) order by i.installment_number)
      from public.installments i where i.sale_id = v_sale.id
    ), '[]'::jsonb)
  ) into v_result
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  return v_result;
end;
$$;

revoke all on function public.create_portal_link(uuid) from public, anon;
grant execute on function public.create_portal_link(uuid) to authenticated;
revoke all on function public.revoke_portal_links(uuid) from public, anon;
grant execute on function public.revoke_portal_links(uuid) to authenticated;
revoke all on function public.portal_view(text) from public;
grant execute on function public.portal_view(text) to anon, authenticated;
