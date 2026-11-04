-- Pix for installments, paid by the customer in the app. The charge is created by the server at CredMaisPay Bank and
-- attached here with the service role (nobody can store a Pix code of their own). The existing webhook settles the
-- installment through installments.provider_charge_id (record_provider_payment), so the payout to the store follows.

alter table public.installments
  add column pix_copy_paste text,
  add column pix_expires_at timestamptz;

-- What the customer may pay by Pix: one open installment of their own purchase (session token checked here),
-- not renegotiated, with the amount the app shows (installment plus late charges when overdue).
create function public.customer_installment_pix_target(p_token text, p_sale_id uuid, p_number integer)
returns table (
  installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz, has_boleto boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cpf text := private.customer_session_cpf(p_token);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if v_cpf is null then raise exception 'session required' using errcode = '42501'; end if;
  return query
    select i.id,
           (i.amount_cents + case when i.due_on < v_today then private.late_charges_cents(i.amount_cents, i.due_on, v_today) else 0 end)::bigint,
           a.protocol, c.full_name, c.cpf, c.email,
           i.provider_charge_id, i.pix_copy_paste, i.pix_expires_at,
           (i.provider_charge_id is not null and i.pix_copy_paste is null)
    from public.installments i
    join public.sales s on s.id = i.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and i.installment_number = p_number and c.cpf = v_cpf
      and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null;
end;
$$;

-- Attaches the Pix charge to the installment (server only). A boleto charge already linked is never replaced,
-- and an active Pix is kept, so double clicks reuse the same code.
create function public.attach_installment_charge(p_installment_id uuid, p_charge_id text, p_copy_paste text, p_expires_at timestamptz, p_amount_cents bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.installments;
  v_application_id uuid;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_item from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_item.status in ('paid', 'cancelled') or v_item.agreement_id is not null then raise exception 'installment is not payable' using errcode = '22023'; end if;
  if v_item.provider_charge_id is not null and v_item.pix_copy_paste is null then raise exception 'installment has a boleto charge' using errcode = '22023'; end if;
  if v_item.pix_copy_paste is not null and v_item.pix_expires_at > now() then raise exception 'a pix charge is still active' using errcode = '22023'; end if;
  if p_charge_id is null or length(p_charge_id) > 120 or p_copy_paste is null or length(p_copy_paste) > 1000
    or p_expires_at is null or p_expires_at > now() + interval '4 days' or p_amount_cents < v_item.amount_cents then
    raise exception 'invalid charge details' using errcode = '22023';
  end if;
  update public.installments set provider_charge_id = p_charge_id, pix_copy_paste = p_copy_paste, pix_expires_at = p_expires_at where id = v_item.id;
  select application_id into v_application_id from public.sales where id = v_item.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_item.store_id, v_application_id, null, 'installment.pix_created',
    jsonb_build_object('installment_id', v_item.id, 'installment_number', v_item.installment_number, 'amount_cents', p_amount_cents, 'expires_at', p_expires_at));
end;
$$;

revoke all on function public.customer_installment_pix_target(text, uuid, integer) from public;
revoke all on function public.attach_installment_charge(uuid, text, text, timestamptz, bigint) from public, anon, authenticated;
grant execute on function public.customer_installment_pix_target(text, uuid, integer) to anon, authenticated;
grant execute on function public.attach_installment_charge(uuid, text, text, timestamptz, bigint) to service_role;
