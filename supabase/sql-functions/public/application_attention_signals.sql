CREATE OR REPLACE FUNCTION public.application_attention_signals(p_application_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
    v_signals := v_signals || jsonb_build_object('kind', 'restriction', 'text', 'CPF na lista de restrição da CredCompras.');
  end if;
  if v_customer.birth_date is not null and v_customer.birth_date > (current_date - interval '18 years') then
    v_signals := v_signals || jsonb_build_object('kind', 'age', 'text', 'Data de nascimento indica menos de 18 anos.');
  end if;
  v_commitment := public.application_income_commitment(p_application_id);
  if (v_commitment ->> 'ratio')::numeric > 0.3 then
    v_signals := v_signals || jsonb_build_object('kind', 'commitment', 'text', format('Parcelas somam %s%% da renda informada.', round((v_commitment ->> 'ratio')::numeric * 100)));
  end if;
  return v_signals;
end; $$;
