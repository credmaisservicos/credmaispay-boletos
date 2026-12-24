CREATE OR REPLACE FUNCTION public.application_income_commitment(p_application_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end; $$;
