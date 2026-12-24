CREATE OR REPLACE FUNCTION public.store_commercial_alerts() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_ler'); v_today date:=(now() at time zone 'America/Sao_Paulo')::date; v_result jsonb;
begin
 with quotes as materialized (
  select q.* from public.store_quotations q where q.store_id=v_store and q.stage in('open','sent') and (private.store_sees_all() or q.created_by=(select auth.uid())) and private.crm_can_customer(q.customer_id)
 ), leads as materialized (
  select i.* from public.customer_purchase_interests i where i.store_id=v_store and i.stage='saved' and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null and private.crm_can_customer(c.id)))
 ), items as (
  select 'quotation' kind,q.id,q.description label,'/loja/orcamentos?editar='||q.id href,least(q.valid_until,q.next_contact_on) due_date from quotes q where q.valid_until<=v_today+3 or q.next_contact_on<=v_today
  union all select 'interest',i.id,i.description,'/loja/orcamentos?interesse='||i.id,i.created_at::date from leads i
 ) select jsonb_build_object('expired_quotes',(select count(*) from quotes where valid_until<v_today),'expiring_quotes',(select count(*) from quotes where valid_until between v_today and v_today+3),
 'overdue_contacts',(select count(*) from quotes where next_contact_on<v_today),'today_contacts',(select count(*) from quotes where next_contact_on=v_today),'new_leads',(select count(*) from leads),'total',(select count(*) from items),
 'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.due_date,i.kind,i.id) from(select * from items order by due_date,kind,id limit 8)i),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
