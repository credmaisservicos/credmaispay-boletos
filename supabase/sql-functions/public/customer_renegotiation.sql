CREATE OR REPLACE FUNCTION public.customer_renegotiation(p_token text, p_sale_id uuid, p_entry bigint, p_count integer, p_capacity bigint, p_submit boolean DEFAULT false, p_expected_total bigint DEFAULT NULL::bigint) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_cpf text:=private.customer_session_cpf(p_token); v_sale public.sales; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
 v_total bigint; v_left bigint; v_count integer; v_values bigint[]; v_request text; v_existing uuid; v_message text;
begin
 if v_cpf is null then return jsonb_build_object('error','invalid_session'); end if;
 select s.* into v_sale from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
 where s.id=p_sale_id and c.cpf=v_cpf and s.status='active' for update of s;
 if not found then return jsonb_build_object('error','invalid'); end if;
 v_total:=case when v_sale.entry_status='pending' and v_sale.entry_charge_method is distinct from 'store_pix' then v_sale.entry_cents else 0 end;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.installments i where i.sale_id=v_sale.id and i.status not in('paid','cancelled') and i.agreement_id is null;
 select v_total+coalesce(sum(i.amount_cents+private.late_charges_cents(v_sale.id, i.amount_cents,i.due_on,v_today)),0) into v_total
 from public.agreement_installments i join public.agreements a on a.id=i.agreement_id
 where a.sale_id=v_sale.id and a.status='active' and i.status='open';
 if p_entry is null or p_count is null or p_capacity is null or v_total<1 or p_entry<0 or p_entry>=v_total or p_count<0 or p_count>48 or p_capacity<0 then return jsonb_build_object('error','invalid'); end if;
 v_left:=v_total-p_entry;
 v_count:=case when p_count>0 then p_count when p_capacity>0 then least(49,ceil(v_left::numeric/p_capacity))::integer else 0 end;
 if v_count<1 or v_count>48 or v_count>v_left then return jsonb_build_object('error','invalid');end if;
 select array_agg(v_left/v_count+case when n<=v_left%v_count then 1 else 0 end order by n) into v_values from generate_series(1,v_count) n;
 if p_capacity>0 and v_values[1]>p_capacity then return jsonb_build_object('error','invalid');end if;
 if p_submit then
  if p_expected_total is distinct from v_total then return jsonb_build_object('error','changed');end if;
  select r.id into v_existing from public.customer_renegotiation_requests q join public.customer_requests r on r.id=q.request_id
   where q.sale_id=v_sale.id and r.cpf=v_cpf and r.status in('open','answered') order by r.created_at desc limit 1;
  if v_existing is not null then return jsonb_build_object('request_id',v_existing,'duplicate',true);end if;
  v_message:=format('Proposta de renegociação para análise humana. Dívida consultada: %s centavos. Entrada: %s centavos. Parcelas mensais em centavos: %s. Total sem desconto: %s centavos. Simulação sem aceite e sem alteração da dívida.',v_total,p_entry,array_to_string(v_values,', '),v_total);
  v_request:=public.customer_create_request(p_token,'renegociacao',v_sale.id,v_message);
  if v_request !~ '^[0-9a-f-]{36}$' then return jsonb_build_object('error',v_request);end if;
  insert into public.customer_renegotiation_requests(request_id,sale_id,total_cents,entry_cents,installment_cents) values(v_request::uuid,v_sale.id,v_total,p_entry,v_values);
  return jsonb_build_object('request_id',v_request);
 end if;
 return jsonb_build_object('total_cents',v_total,'entry_cents',p_entry,'installments',v_values,'as_of',v_today);
end $_$;
