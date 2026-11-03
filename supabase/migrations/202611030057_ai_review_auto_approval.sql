-- AI credit opinion and rule-based automatic approval of easy cases.
-- The AI only writes an opinion. Approval without a person happens only when an admin turned it on and every fixed
-- rule in auto_approve_application passes (repeat customer, nothing late or written off, no attention signal,
-- no flagged document, amount within the limit). Rejections and requests for information are always made by a person.

alter table public.application_decisions alter column operator_id drop not null;  -- null = automatic approval

alter table public.platform_settings
  add column auto_approve_enabled boolean not null default false,
  add column auto_approve_max_cents bigint not null default 50000 check (auto_approve_max_cents between 0 and 10000000),
  add column auto_approve_min_paid integer not null default 3 check (auto_approve_min_paid between 1 and 100);

create table public.application_ai_reviews (
  application_id uuid primary key references public.applications(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  -- 'unavailable' = the AI gave no usable answer; kept so the worker does not pay for the same request every minute.
  recommendation text not null check (recommendation in ('approve', 'reject', 'request_info', 'unavailable')),
  summary text not null check (length(summary) between 1 and 1000),
  points jsonb not null default '[]'::jsonb,
  model text not null,
  auto_result text,
  created_at timestamptz not null default now()
);
alter table public.application_ai_reviews enable row level security;
create policy "operators read ai reviews" on public.application_ai_reviews for select to authenticated using ((select private.is_operator()));
revoke all on public.application_ai_reviews from anon, authenticated;
grant select on public.application_ai_reviews to authenticated;

-- The cron worker (service role) reads the same commitment and signals the analyst sees.
CREATE OR REPLACE FUNCTION public.application_income_commitment(p_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_app public.applications;
  v_customer public.customers;
  v_proposed numeric;
  v_other numeric;
  v_count bigint;
begin
  if not (select private.is_operator()) and (select auth.role()) is distinct from 'service_role' then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;
  v_proposed := v_app.proposed_installment_cents * private.monthly_factor(v_app.proposed_payment_frequency);
  select coalesce(sum(s.installment_cents * private.monthly_factor(s.payment_frequency)), 0), count(*)
  into v_other, v_count
  from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and s.status = 'active' and a.id <> v_app.id
    and exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled'));
  return jsonb_build_object(
    'income_cents', v_customer.monthly_income_cents,
    'proposed_monthly_cents', round(v_proposed),
    'other_monthly_cents', round(v_other),
    'other_sales', v_count,
    'ratio', case when coalesce(v_customer.monthly_income_cents, 0) > 0 then round((v_proposed + v_other) / v_customer.monthly_income_cents, 4) end
  );
end; $function$;

CREATE OR REPLACE FUNCTION public.application_attention_signals(p_application_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_app public.applications;
  v_customer public.customers;
  v_signals jsonb := '[]'::jsonb;
  v_count bigint;
  v_commitment jsonb;
begin
  if not (select private.is_operator()) and (select auth.role()) is distinct from 'service_role' then raise exception 'operator access required' using errcode = '42501'; end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return '[]'::jsonb; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;

  select count(distinct cpf) into v_count from public.customers where regexp_replace(phone, '\D', '', 'g') = regexp_replace(v_customer.phone, '\D', '', 'g') and cpf <> v_customer.cpf;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'phone', 'text', format('O mesmo telefone aparece em %s outro(s) CPF(s).', v_count)); end if;
  if coalesce(v_customer.email, '') <> '' then
    select count(distinct cpf) into v_count from public.customers where lower(email) = lower(v_customer.email) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'email', 'text', format('O mesmo e-mail aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  if coalesce(v_customer.postal_code, '') <> '' and coalesce(v_customer.address_number, '') <> '' then
    select count(distinct cpf) into v_count from public.customers
    where postal_code = v_customer.postal_code and lower(trim(address_number)) = lower(trim(v_customer.address_number)) and cpf <> v_customer.cpf;
    if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'address', 'text', format('O mesmo endereço (CEP e número) aparece em %s outro(s) CPF(s).', v_count)); end if;
  end if;
  select count(distinct a.store_id) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.submitted_at > now() - interval '7 days' and a.store_id <> v_app.store_id;
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'stores', 'text', format('Este CPF pediu crédito em %s outra(s) loja(s) nos últimos 7 dias.', v_count)); end if;
  select count(*) into v_count from public.applications a join public.customers c on c.id = a.customer_id
  where c.cpf = v_customer.cpf and a.id <> v_app.id and a.status = 'rejected' and a.updated_at > now() - interval '90 days';
  if v_count > 0 then v_signals := v_signals || jsonb_build_object('kind', 'rejected', 'text', format('%s solicitação(ões) recusada(s) deste CPF nos últimos 90 dias.', v_count)); end if;
  if exists (select 1 from public.cpf_restrictions r where r.cpf = v_customer.cpf and r.removed_at is null) then
    v_signals := v_signals || jsonb_build_object('kind', 'restriction', 'text', 'CPF na lista de restrição da CredMaisPay.');
  end if;
  if v_customer.birth_date is not null and v_customer.birth_date > (current_date - interval '18 years') then
    v_signals := v_signals || jsonb_build_object('kind', 'age', 'text', 'Data de nascimento indica menos de 18 anos.');
  end if;
  v_commitment := public.application_income_commitment(p_application_id);
  if (v_commitment ->> 'ratio')::numeric > 0.3 then
    v_signals := v_signals || jsonb_build_object('kind', 'commitment', 'text', format('Parcelas somam %s%% da renda informada.', round((v_commitment ->> 'ratio')::numeric * 100)));
  end if;
  return v_signals;
end; $function$;


-- Decision body shared by the analyst (review_application) and the automatic approval.
create or replace function private.apply_decision(
  p_application_id uuid, p_action text, p_reason text, p_approved_sale_amount_cents bigint, p_approved_entry_cents bigint,
  p_approved_installment_count integer, p_approved_addon_rate_bps integer, p_valid_until date, p_actor uuid, p_automatic boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
begin
  if p_action not in ('approved', 'rejected', 'needs_information') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_action in ('rejected', 'needs_information') and length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_action = 'approved' and (
    coalesce(p_approved_sale_amount_cents, 0) <= 0
    or coalesce(p_approved_entry_cents, -1) < 0
    or coalesce(p_approved_entry_cents, 0) >= coalesce(p_approved_sale_amount_cents, 0)
    or coalesce(p_approved_installment_count, 0) not between 1 and 48
    or coalesce(p_approved_addon_rate_bps, -1) not between 0 and 10000
    or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date
  ) then
    raise exception 'approved terms are incomplete or invalid' using errcode = '22023';
  end if;

  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('submitted', 'in_review') then
    raise exception 'application cannot be reviewed from current status' using errcode = '22023';
  end if;
  if p_action = 'approved' and p_approved_sale_amount_cents > v_application.proposed_sale_amount_cents then
    raise exception 'approved sale amount cannot exceed the proposal' using errcode = '22023';
  end if;
  if p_action = 'approved' then
    v_total_installments_cents := (p_approved_sale_amount_cents - p_approved_entry_cents)
      + p_approved_installment_count::bigint
        * round(p_approved_sale_amount_cents::numeric * p_approved_addon_rate_bps / 10000)::bigint;
    v_installment_cents := ceil(v_total_installments_cents::numeric / p_approved_installment_count)::bigint;
  end if;

  v_status := case p_action
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'needs_information'
  end;
  insert into public.application_decisions (
    store_id, application_id, operator_id, action, reason, approved_sale_amount_cents,
    approved_entry_cents, approved_installment_count, approved_installment_cents,
    approved_payment_frequency, approved_addon_rate_bps, approved_total_installments_cents,
    pricing_version, valid_until
  ) values (
    v_application.store_id, p_application_id, p_actor, p_action, nullif(trim(p_reason), ''),
    p_approved_sale_amount_cents, p_approved_entry_cents, p_approved_installment_count,
    v_installment_cents, case when p_action = 'approved' then v_application.proposed_payment_frequency end,
    p_approved_addon_rate_bps, v_total_installments_cents, 1, p_valid_until
  );
  update public.applications set status = v_status, updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, p_actor, 'application.' || p_action,
    jsonb_build_object('valid_until', p_valid_until, 'payment_frequency', v_application.proposed_payment_frequency,
      'addon_rate_bps', p_approved_addon_rate_bps, 'pricing_version', 1,
      'total_installments_cents', v_total_installments_cents, 'automatic', p_automatic));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.' || p_action
  from public.user_memberships as m
  where m.store_id = v_application.store_id and m.role in ('store_admin', 'store_staff') and m.active;
end;
$$;
revoke all on function private.apply_decision(uuid, text, text, bigint, bigint, integer, integer, date, uuid, boolean) from public, anon, authenticated;

create or replace function public.review_application(
  p_application_id uuid,
  p_action text,
  p_reason text default null,
  p_approved_sale_amount_cents bigint default null,
  p_approved_entry_cents bigint default null,
  p_approved_installment_count integer default null,
  p_approved_addon_rate_bps integer default 0,
  p_valid_until date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  perform private.apply_decision(p_application_id, p_action, p_reason, p_approved_sale_amount_cents, p_approved_entry_cents,
    p_approved_installment_count, p_approved_addon_rate_bps, p_valid_until, (select auth.uid()), false);
end;
$$;

-- What the AI reads: the proposal and the internal history, without name, CPF, phone, e-mail or address.
create or replace function public.ai_review_input(p_application_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_app public.applications;
  v_customer public.customers;
  v_history jsonb;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_app from public.applications where id = p_application_id;
  if not found then return null; end if;
  select * into v_customer from public.customers where id = v_app.customer_id;
  select jsonb_build_object(
    'previous_sales', count(distinct s.id),
    'paid_installments', count(i.id) filter (where i.status = 'paid'),
    'paid_late_installments', count(i.id) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date > i.due_on),
    'overdue_installments', count(i.id) filter (where i.status not in ('paid', 'cancelled') and i.due_on < (now() at time zone 'America/Sao_Paulo')::date),
    'open_installments', count(i.id) filter (where i.status not in ('paid', 'cancelled')),
    'written_off_installments', count(i.id) filter (where i.written_off_at is not null),
    'agreement_installments', count(i.id) filter (where i.agreement_id is not null)
  ) into v_history
  from public.sales s
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  left join public.installments i on i.sale_id = s.id
  where c.cpf = v_customer.cpf and a.id <> v_app.id;
  return jsonb_build_object(
    'status', v_app.status,
    'proposal', jsonb_build_object(
      'sale_cents', v_app.proposed_sale_amount_cents, 'entry_cents', v_app.proposed_entry_cents,
      'installment_count', v_app.proposed_installment_count, 'installment_cents', v_app.proposed_installment_cents,
      'frequency', v_app.proposed_payment_frequency, 'first_due_on', v_app.proposed_first_due_on,
      'product', v_app.sale_description, 'store_notes', v_app.store_notes),
    'customer', jsonb_build_object(
      'age', case when v_customer.birth_date is null then null else extract(year from age(v_customer.birth_date))::int end,
      'occupation', v_customer.occupation, 'monthly_income_cents', v_customer.monthly_income_cents,
      'city', v_customer.city, 'state', v_customer.state),
    'documents', (select coalesce(jsonb_agg(d.document_type order by d.document_type), '[]'::jsonb)
      from public.application_documents d where d.application_id = v_app.id and d.active),
    'document_issues', (select coalesce(jsonb_agg(r.issue), '[]'::jsonb) from public.document_reviews r where r.application_id = v_app.id),
    'commitment', public.application_income_commitment(p_application_id),
    'signals', public.application_attention_signals(p_application_id),
    'history', coalesce(v_history, '{}'::jsonb)
  );
end;
$$;
revoke all on function public.ai_review_input(uuid) from public, anon, authenticated;
grant execute on function public.ai_review_input(uuid) to service_role;

-- Approves without a person only when every fixed rule passes. Returns 'approved' or the first rule that failed.
create or replace function public.auto_approve_application(p_application_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.platform_settings;
  v_app public.applications;
  v_input jsonb;
  v_history jsonb;
  v_rate integer;
  v_result text;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  select * into v_settings from public.platform_settings where singleton;
  select * into v_app from public.applications where id = p_application_id for update;
  v_input := public.ai_review_input(p_application_id);
  v_history := v_input -> 'history';
  v_result := case
    when not coalesce(v_settings.auto_approve_enabled, false) then 'desligada'
    when v_app.id is null or v_app.status <> 'submitted' then 'status'
    when (select r.recommendation from public.application_ai_reviews r where r.application_id = p_application_id) is distinct from 'approve' then 'parecer'
    when v_app.proposed_sale_amount_cents - v_app.proposed_entry_cents > v_settings.auto_approve_max_cents then 'valor'
    when jsonb_array_length(coalesce(v_input -> 'signals', '[]'::jsonb)) > 0 then 'sinais'
    when jsonb_array_length(coalesce(v_input -> 'document_issues', '[]'::jsonb)) > 0 then 'documentos'
    when coalesce((v_history ->> 'paid_installments')::int, 0) < v_settings.auto_approve_min_paid then 'historico'
    when coalesce((v_history ->> 'paid_late_installments')::int, 0) + coalesce((v_history ->> 'overdue_installments')::int, 0)
      + coalesce((v_history ->> 'written_off_installments')::int, 0) + coalesce((v_history ->> 'agreement_installments')::int, 0) > 0 then 'atrasos'
    else 'approved'
  end;
  if v_result = 'approved' then
    v_rate := case v_app.proposed_payment_frequency
      when 'weekly' then v_settings.default_weekly_rate_bps
      when 'fortnightly' then v_settings.default_fortnightly_rate_bps
      else v_settings.default_addon_rate_bps end;
    perform private.apply_decision(p_application_id, 'approved',
      'Aprovada automaticamente: cliente com histórico de pagamento em dia e valor dentro do limite.',
      v_app.proposed_sale_amount_cents, v_app.proposed_entry_cents, v_app.proposed_installment_count, v_rate,
      (now() at time zone 'America/Sao_Paulo')::date + coalesce(v_settings.approval_valid_days, 7), null, true);
  end if;
  update public.application_ai_reviews set auto_result = v_result where application_id = p_application_id;
  return v_result;
end;
$$;
revoke all on function public.auto_approve_application(uuid) from public, anon, authenticated;
grant execute on function public.auto_approve_application(uuid) to service_role;

-- Admin switch and limits for the automatic approval.
create or replace function public.set_auto_approval(p_enabled boolean, p_max_cents bigint, p_min_paid integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.operator_can('settings')) then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  update public.platform_settings
  set auto_approve_enabled = p_enabled, auto_approve_max_cents = p_max_cents, auto_approve_min_paid = p_min_paid,
      updated_by = (select auth.uid()), updated_at = now()
  where singleton;
  insert into public.security_events (actor_id, event_type, details)
  values ((select auth.uid()), 'settings.changed', jsonb_build_object('auto_approve_enabled', p_enabled,
    'auto_approve_max_cents', p_max_cents, 'auto_approve_min_paid', p_min_paid));
end;
$$;
revoke all on function public.set_auto_approval(boolean, bigint, integer) from public, anon;
grant execute on function public.set_auto_approval(boolean, bigint, integer) to authenticated;
