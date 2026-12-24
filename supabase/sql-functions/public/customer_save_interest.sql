CREATE OR REPLACE FUNCTION public.customer_save_interest(p_token text, p_store_id uuid, p_request_key uuid, p_description text, p_amount_cents bigint, p_entry_cents bigint, p_installment_count integer, p_payment_frequency text, p_contact_name text, p_contact_phone text, p_contact_consent boolean) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text:=private.customer_session_cpf(p_token); v_id uuid;
begin
  if v_cpf is null then raise exception 'customer session required' using errcode='42501'; end if;
  if p_contact_consent is distinct from true or length(trim(coalesce(p_contact_name,''))) not between 2 and 180 or coalesce(p_contact_phone,'') !~ '^[0-9]{10,11}$' then raise exception 'contact and sharing consent required' using errcode='22023'; end if;
  perform 1 from public.stores where id=p_store_id and active and slug not like 'loja-teste-qa-%' for key share;
  if not found then raise exception 'active partner store required' using errcode='22023'; end if;
  if p_installment_count is null or p_installment_count>private.store_max_installments(p_store_id) then raise exception 'installment limit exceeded' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf||':purchase-interest',0));
  select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and request_key=p_request_key;
  if v_id is not null then return v_id; end if;
  select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and description=trim(p_description) and amount_cents=p_amount_cents and entry_cents=p_entry_cents and installment_count=p_installment_count and payment_frequency=p_payment_frequency and stage in ('saved','contacted','quoted');
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.customer_purchase_interests where cpf=v_cpf and created_at>=now()-interval '24 hours')>=20 then raise exception 'daily interest limit reached' using errcode='22023'; end if;
  insert into public.customer_purchase_interests(cpf,store_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,contact_name,contact_phone)
    values(v_cpf,p_store_id,p_request_key,trim(p_description),p_amount_cents,p_entry_cents,p_installment_count,p_payment_frequency,trim(p_contact_name),p_contact_phone)
    on conflict do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and description=trim(p_description) and amount_cents=p_amount_cents and entry_cents=p_entry_cents and installment_count=p_installment_count and payment_frequency=p_payment_frequency and stage in ('saved','contacted','quoted'); end if;
  return v_id;
end; $_$;
