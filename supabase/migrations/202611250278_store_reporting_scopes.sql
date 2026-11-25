-- Whole-unit reports contain sales descriptions and goals. Private bodies retain their calculations.
alter function public.store_insights(integer) set schema private;
alter function public.store_benchmarks() set schema private;
revoke all on function private.store_insights(integer), private.store_benchmarks() from public, anon, authenticated, service_role;

create function public.store_insights(p_days integer)
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when (select private.store_can('propostas_ler')) and (select private.store_sees_all())
    then private.store_insights(p_days) end
$$;

create function public.store_benchmarks()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when (select private.store_can('financeiro_ler')) and (select private.store_can('propostas_ler'))
      and (select private.store_sees_all()) then private.store_benchmarks() end
$$;

revoke all on function public.store_insights(integer), public.store_benchmarks() from public, anon;
grant execute on function public.store_insights(integer), public.store_benchmarks() to authenticated;

-- Renegotiation rows and their payment documents follow the underlying sale.
alter policy agreements_staff_capability on public.agreements using (
  (select private.is_operator()) or (((select private.store_can('financeiro_ler')) or (select private.store_can('propostas_ler')))
    and ((select private.store_sees_all()) or (select private.can_see_sale(sale_id))))
);
alter policy agreement_items_staff_capability on public.agreement_items using (
  (select private.is_operator()) or exists (select 1 from public.agreements a where a.id = agreement_items.agreement_id)
);
alter policy agreement_installments_staff_capability on public.agreement_installments using (
  (select private.is_operator()) or exists (select 1 from public.agreements a where a.id = agreement_id and a.store_id = agreement_installments.store_id)
);

create or replace function public.sale_cancellation_preview(p_sale_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'status', s.status,
    'open_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'open_cents', (select coalesce(sum(i.amount_cents), 0) from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')),
    'paid_installments', (select count(*) from public.installments i where i.sale_id = s.id and i.status = 'paid'),
    'scheduled_reminders', (select count(*) from public.notification_jobs j join public.installments i on i.id = j.installment_id
      where i.sale_id = s.id and j.status = 'scheduled' and i.status not in ('paid', 'cancelled')),
    'pending_payouts', (select count(*) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'pending_payouts_cents', (select coalesce(sum(p.amount_cents), 0) from public.store_payouts p where p.sale_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'failed')),
    'entry_status', s.entry_status,
    'entry_cents', s.entry_cents)
    - case when (select private.is_operator()) or (select private.store_can('repasses_ler'))
      then array[]::text[] else array['pending_payouts', 'pending_payouts_cents'] end
  from public.sales s
  where s.id = p_sale_id
    and ((select private.is_operator()) or (s.store_id = (select private.current_store_id())
      and (select private.store_can('propostas_ler')) and (select private.store_can('vendas_cancelar'))
      and (select private.can_see_application(s.application_id))));
$function$;

create or replace function public.store_customer_tag(p_customer_id uuid, p_action text, p_tag text default null)
returns text[] language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := (select private.current_store_id());
  -- Same normalization as normalizeCustomerTag() in src/lib/store/customer-tags.ts.
  v_tag text := lower(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g'));
  v_tags text[];
begin
  if v_store is null or not (select private.store_can('clientes_editar')) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;
  if p_action is null or p_action not in ('add', 'remove', 'favorite', 'unfavorite') then
    raise exception 'invalid action' using errcode = '22023';
  end if;
  if (p_action = 'add' and char_length(v_tag) not between 1 and 24)
    or (p_action = 'remove' and char_length(v_tag) not between 1 and 30)
    or (p_action in ('add', 'remove') and v_tag ~ '[[:cntrl:]]') then
    raise exception 'invalid tag' using errcode = '22023';
  end if;
  if not exists (select 1 from public.customers c where c.id = p_customer_id and c.store_id = v_store
    and ((select private.store_sees_all()) or c.created_by = (select auth.uid()) or exists (
      select 1 from public.applications a where a.customer_id = c.id and a.store_id = c.store_id and a.created_by = (select auth.uid())))) then
    raise exception 'customer access denied' using errcode = '42501';
  end if;

  -- Only adding creates the row (an empty row would block deleting the customer, see manage_customer_registration).
  if p_action in ('add', 'favorite') then
    insert into public.store_customer_tags (store_id, customer_id) values (v_store, p_customer_id)
      on conflict (store_id, customer_id) do nothing;
  end if;
  select t.tags into v_tags from public.store_customer_tags t
    where t.store_id = v_store and t.customer_id = p_customer_id for update;
  if not found then return '{}'::text[]; end if;

  if p_action = 'add' and not (v_tag = any (v_tags)) then
    if cardinality(v_tags) >= 8 then raise exception 'too many tags' using errcode = '22023'; end if;
    v_tags := v_tags || v_tag;
  elsif p_action = 'remove' then
    v_tags := array_remove(v_tags, v_tag);
  end if;

  update public.store_customer_tags t
  set tags = v_tags,
      favorite = case p_action when 'favorite' then true when 'unfavorite' then false else t.favorite end,
      updated_at = now()
  where t.store_id = v_store and t.customer_id = p_customer_id;
  return v_tags;
end; $$;

create or replace function public.create_identity_capture(p_application_id uuid, p_token_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_expires timestamptz := now() + interval '30 minutes';
  v_store uuid := (select private.current_store_id());
begin
  select * into v_app from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('credit'))
    or (v_store is not null and v_store = v_app.store_id and (select private.store_can('propostas_ler'))
      and (select private.store_can('documentos_ler')) and (select private.store_can('propostas_complementar'))
      and (select private.can_see_application(p_application_id)))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  if v_app.status not in ('submitted', 'in_review', 'needs_information') then raise exception 'application not open' using errcode = '55000'; end if;
  if not exists (select 1 from public.application_documents where application_id = p_application_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')) then
    raise exception 'identity document missing' using errcode = '55000';
  end if;
  update public.application_identity_checks set status = 'expired', finished_at = now()
  where application_id = p_application_id and status in ('pending', 'processing');
  insert into public.application_identity_checks (application_id, store_id, provider, status, token_hash, expires_at, created_by)
  values (p_application_id, v_app.store_id, 'vision-local', 'pending', p_token_hash, v_expires, (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_app.store_id, p_application_id, (select auth.uid()), 'identity.capture_created', jsonb_build_object('expires_at', v_expires));
  return v_expires;
end; $$;

create or replace function public.claim_document_precheck(p_document_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_store uuid := (select private.current_store_id());
  v_document public.application_documents;
  v_status text;
  v_existing public.document_ai_prechecks;
begin
  if v_store is null or not ((select private.store_can('propostas_ler'))
    and (select private.store_can('documentos_ler'))
    and ((select private.store_can('propostas_criar')) or (select private.store_can('propostas_complementar')))) then raise exception 'store access required' using errcode = '42501'; end if;
  select * into v_document from public.application_documents where id = p_document_id and store_id = v_store and active;
  if not found or not (select private.can_see_application(v_document.application_id)) then return 'not_allowed'; end if;
  select a.status into v_status from public.applications a where a.id = v_document.application_id;
  if v_status not in ('draft', 'submitted', 'in_review', 'needs_information') then return 'not_allowed'; end if;

  select * into v_existing from public.document_ai_prechecks where document_id = p_document_id for update;
  if found and v_existing.status in ('ok', 'attention') then return 'done'; end if;
  if found and v_existing.status = 'pending' and v_existing.created_at > now() - interval '3 minutes' then return 'busy'; end if;
  if (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 hour') >= 40
    or (select count(*) from public.document_ai_prechecks c where c.store_id = v_store and c.created_at > now() - interval '1 day') >= 300 then
    return 'rate_limited';
  end if;

  insert into public.document_ai_prechecks (document_id, store_id, application_id, requested_by)
  values (p_document_id, v_store, v_document.application_id, (select auth.uid()))
  on conflict (document_id) do update
    set status = 'pending', legible = null, matches_form = null, summary = null, findings = '[]'::jsonb, model = null,
        requested_by = excluded.requested_by, created_at = now(), finished_at = null;
  return 'claimed';
end;
$$;
