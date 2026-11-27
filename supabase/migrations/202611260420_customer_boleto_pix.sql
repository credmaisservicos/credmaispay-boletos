-- Retrieve a Pix already issued with the same Asaas boleto. This function never creates or replaces a charge.
create function public.customer_boleto_pix(p_token text, p_sale_id uuid, p_number integer, p_agreement boolean, p_environment text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with sale as (
    select s.id, s.store_id
    from public.sales s
    join public.applications a on a.id=s.application_id and a.store_id=s.store_id
    join public.customers c on c.id=a.customer_id and c.store_id=a.store_id
    where s.id=p_sale_id and s.status='active' and c.cpf=(select private.customer_session_cpf(p_token))
      and private.sale_contract_payment_allowed(s.id) and not private.customer_payment_proof_pending(s.id)
      and not exists(select 1 from public.sale_payment_creations r where r.sale_id=s.id and r.expires_at>now())
      and not exists(select 1 from public.sale_payoffs p where p.sale_id=s.id and p.status='open' and p.charge_expires_at>now())
  ), boleto as (
    select i.id, i.store_id, 'installment' as kind, i.provider_charge_id as charge_id,
      i.amount_cents, i.pix_copy_paste, i.pix_expires_at
    from sale s
    join public.installments i on i.sale_id=s.id and i.store_id=s.store_id
    where p_agreement is false and i.installment_number=p_number and i.status not in ('paid','cancelled') and i.agreement_id is null
      and (i.boleto_url ~ '^https://' or nullif(i.digitable_line,'') is not null)
      and not exists(select 1 from public.installment_bundles b where b.sale_id=s.id and b.status='open'
        and b.charge_expires_at>now() and i.id=any(b.installment_ids))
    union all
    select i.id, i.store_id, 'agreement_installment', i.pix_charge_id, i.amount_cents, i.pix_copy_paste, i.pix_expires_at
    from sale s
    join public.agreements a on a.sale_id=s.id and a.store_id=s.store_id and a.status='active'
    join public.agreement_installments i on i.agreement_id=a.id and i.store_id=a.store_id
    where p_agreement is true and i.number=p_number and i.status='open'
      and (i.boleto_url ~ '^https://' or nullif(i.digitable_line,'') is not null)
  )
  select jsonb_agg(jsonb_build_object('copyPaste',b.pix_copy_paste,'expiresAt',b.pix_expires_at,'amountCents',o.amount_cents))->0
  from boleto b
  join public.asaas_operations o on o.environment=p_environment and o.kind='charge' and o.remote_id=split_part(b.charge_id,':',3)
    and o.store_id=b.store_id and o.target_reference=b.kind||':'||b.id::text
    and o.billing_type='BOLETO' and o.state='created' and o.amount_cents>=b.amount_cents
  where p_environment in ('sandbox','production') and b.charge_id='asaas:'||o.environment||':'||o.remote_id
    and o.remote_id ~ '^pay_[A-Za-z0-9_-]{1,80}$' and length(b.pix_copy_paste) between 1 and 1000 and b.pix_expires_at>now()
  having count(*)=1;
$$;
revoke all on function public.customer_boleto_pix(text,uuid,integer,boolean,text) from public;
grant execute on function public.customer_boleto_pix(text,uuid,integer,boolean,text) to anon, authenticated;
notify pgrst, 'reload schema';
