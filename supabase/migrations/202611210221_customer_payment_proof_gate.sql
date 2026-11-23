-- Keep portal payment details private while a receipt is being checked.
alter function public.portal_view(text) set schema private;
alter function private.portal_view(text) rename to portal_view_before_proof_gate;
revoke all on function private.portal_view_before_proof_gate(text) from public, anon, authenticated, service_role;

create function public.portal_view(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_result jsonb; v_sale_id uuid; v_pending boolean; v_items jsonb; v_agreement jsonb;
begin
  v_result := private.portal_view_before_proof_gate(p_token);
  if v_result is null then return null; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then return null; end if;
  select exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') into v_pending;
  v_result := v_result || jsonb_build_object('payment_review_pending', v_pending);
  if not v_pending then return v_result; end if;

  v_result := jsonb_set(v_result, '{entry_pix}', 'null'::jsonb, true);
  v_result := jsonb_set(v_result, '{entry_pix_expires_at}', 'null'::jsonb, true);
  select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
  from jsonb_array_elements(coalesce(v_result -> 'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
  v_result := jsonb_set(v_result, '{installments}', v_items, true);

  v_agreement := v_result -> 'agreement';
  if jsonb_typeof(v_agreement) = 'object' then
    select coalesce(jsonb_agg(value - 'boleto_url' - 'digitable_line' order by ordinal), '[]'::jsonb) into v_items
    from jsonb_array_elements(coalesce(v_agreement -> 'installments', '[]'::jsonb)) with ordinality as items(value, ordinal);
    v_agreement := jsonb_set(v_agreement, '{installments}', v_items, true);
    v_result := jsonb_set(v_result, '{agreement}', v_agreement, true);
  end if;
  return v_result;
end; $$;
revoke all on function public.portal_view(text) from public, anon, authenticated;
grant execute on function public.portal_view(text) to anon, authenticated;

-- The token resolver must not return even an existing agreement charge while proof is pending.
create or replace function public.portal_agreement_pix_target(p_token text, p_number integer)
returns table (
  agreement_installment_id uuid, amount_cents bigint, protocol text, payer_name text, payer_cpf text, payer_email text,
  charge_id text, pix_copy_paste text, pix_expires_at timestamptz
)
language plpgsql stable security definer set search_path = '' as $$
declare v_sale_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'link required' using errcode = '42501'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if v_sale_id is null then raise exception 'link required' using errcode = '42501'; end if;
  if p_number is null or p_number not between 1 and 360
    or exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then return; end if;
  return query
    select ai.id,
      (ai.amount_cents + case when ai.due_on < v_today then private.late_charges_cents(ai.amount_cents, ai.due_on, v_today) else 0 end)::bigint,
      a.protocol, c.full_name, c.cpf, c.email, ai.pix_charge_id, ai.pix_copy_paste, ai.pix_expires_at
    from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id
    join public.sales s on s.id = ag.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = v_sale_id and ai.number = p_number and s.status = 'active' and ag.status = 'active' and ai.status = 'open'
      and not exists(select 1 from public.customer_requests r where r.sale_id = s.id and r.kind = 'comprovante' and r.status = 'open');
end; $$;
revoke all on function public.portal_agreement_pix_target(text, integer) from public, anon, authenticated;
grant execute on function public.portal_agreement_pix_target(text, integer) to anon, authenticated;

-- Serialize proof requests with every new charge and every payment reservation on the sale.
create or replace function private.guard_customer_payment_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'comprovante' and new.status = 'open' and new.sale_id is not null then
    perform 1 from public.sales where id = new.sale_id for update;
    if exists(select 1 from public.sale_payment_creations c where c.sale_id = new.sale_id and c.expires_at > now()) then
      raise exception 'payment creation in progress' using errcode = '22023';
    end if;
    -- Existing manual/entry/agreements can be the reason for the proof; the portal hides their payment details while it is open.
    if exists(select 1 from public.sale_payoffs p where p.sale_id = new.sale_id and p.status = 'open' and p.charge_expires_at > now())
      or exists(select 1 from public.installment_bundles b where b.sale_id = new.sale_id and b.status = 'open' and b.charge_expires_at > now())
      or exists(select 1 from public.installments i where i.sale_id = new.sale_id and i.status not in ('paid', 'cancelled') and i.agreement_id is null
        and ((i.pix_copy_paste is not null and i.pix_expires_at > now()) or i.provider_charge_id is not null)) then
      raise exception 'payment already active' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;

create function private.guard_payment_creation_during_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind <> 'manual_writeoff' then
    perform 1 from public.sales where id = new.sale_id for update;
    if exists(select 1 from public.customer_requests r where r.sale_id = new.sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;
create trigger payment_creation_proof_guard before insert on public.sale_payment_creations
  for each row execute function private.guard_payment_creation_during_proof();

create function private.guard_new_customer_charge_during_proof()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_new_charge boolean := false;
begin
  if tg_table_name = 'sales' then
    v_sale_id := new.id;
    if tg_op = 'INSERT' then
      v_new_charge := new.entry_charge_id is not null or new.entry_pix_copy_paste is not null or new.entry_charge_expires_at > now();
    else
      v_new_charge := (new.entry_charge_id is distinct from old.entry_charge_id and new.entry_charge_id is not null)
        or (new.entry_pix_copy_paste is distinct from old.entry_pix_copy_paste and new.entry_pix_copy_paste is not null)
        or (new.entry_charge_expires_at is distinct from old.entry_charge_expires_at and new.entry_charge_expires_at > now());
    end if;
  elsif tg_table_name = 'installments' then
    v_sale_id := new.sale_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.provider_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.provider_charge_id is distinct from old.provider_charge_id and new.provider_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  elsif tg_table_name = 'agreement_installments' then
    select sale_id into v_sale_id from public.agreements where id = new.agreement_id;
    if tg_op = 'INSERT' then
      v_new_charge := new.pix_charge_id is not null or new.pix_copy_paste is not null or new.pix_expires_at > now()
        or new.boleto_url is not null or new.digitable_line is not null;
    else
      v_new_charge := (new.pix_charge_id is distinct from old.pix_charge_id and new.pix_charge_id is not null)
        or (new.pix_copy_paste is distinct from old.pix_copy_paste and new.pix_copy_paste is not null)
        or (new.pix_expires_at is distinct from old.pix_expires_at and new.pix_expires_at > now())
        or (new.boleto_url is distinct from old.boleto_url and new.boleto_url is not null)
        or (new.digitable_line is distinct from old.digitable_line and new.digitable_line is not null);
    end if;
  end if;

  if v_new_charge and v_sale_id is not null then
    perform 1 from public.sales where id = v_sale_id for update;
    if exists(select 1 from public.customer_requests r where r.sale_id = v_sale_id and r.kind = 'comprovante' and r.status = 'open') then
      raise exception 'payment proof is under review' using errcode = '22023';
    end if;
  end if;
  return new;
end; $$;

create trigger sale_entry_proof_charge_guard before insert or update of entry_charge_id, entry_pix_copy_paste, entry_charge_expires_at on public.sales
  for each row execute function private.guard_new_customer_charge_during_proof();
create trigger installment_proof_charge_guard before insert or update of provider_charge_id, pix_copy_paste, pix_expires_at, boleto_url, digitable_line on public.installments
  for each row execute function private.guard_new_customer_charge_during_proof();
create trigger agreement_proof_charge_guard before insert or update of pix_charge_id, pix_copy_paste, pix_expires_at, boleto_url, digitable_line on public.agreement_installments
  for each row execute function private.guard_new_customer_charge_during_proof();

revoke all on function private.guard_customer_payment_proof(), private.guard_payment_creation_during_proof(), private.guard_new_customer_charge_during_proof()
  from public, anon, authenticated;
notify pgrst, 'reload schema';
