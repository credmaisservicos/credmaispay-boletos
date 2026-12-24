-- requires: online-form-conversion.sql
-- Exercise the actual upload hook, not just a conversion on a pre-populated session.
update public.stores set segment='pneus' where id=current_setting('qa.online.store')::uuid;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
do $$
declare
  st uuid := current_setting('qa.online.store')::uuid;
  buyer jsonb := '{"cnpj":"00000000000191","legal_name":"Compradora QA","address":"Rua QA, 456, SP"}';
  sid uuid;
  intake uuid;
  app uuid;
  part text;
  path text;
  ref_day date := date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
  category text;
  i integer;
begin
  foreach category in array array['company','personal','store_terms'] loop
    sid:=gen_random_uuid();
    intake:=gen_random_uuid();
    insert into public.upload_sessions(id,store_id,token_hash,expires_at)
      values(sid,st,replace(sid::text,'-','')||repeat('a',32),now()+interval '3 days');
    insert into public.pre_applications(id, store_id, upload_session_id, full_name, cpf, phone, product, amount_cents, consent_at, buyer_company)
      values(intake,st,sid,'Intake QA',case when category='store_terms' then '11144477735' else '52998224725' end,
        '11999999999','Pneus QA',case when category<>'store_terms' then 80000 end,now(),
        case when category='company' then buyer end);
    i:=0;
    foreach part in array array['identity','address','bank_statement_3','payslip','identity','bank_statement_1','bank_statement_2','other_income'] loop
      i:=i+1;
      if i=8 and category <> 'company' then exit; end if;
      path:=st::text||'/sessions/'||sid::text||'/'||part||i||'.jpg';
      insert into storage.objects(bucket_id,name) values('application-documents',path);
      perform public.register_upload_session_file(sid,part,path,'image/jpeg',750);
      select application_id into app from public.pre_applications where id=intake;
      if (i<7 or (category='company' and i=7) or category='store_terms') and app is not null then
        raise exception 'premature conversion for %, step %', category,i;
      end if;
    end loop;
    if category='store_terms' then
      perform set_config('qa.online.unpriced',intake::text,true);
      if exists(select from public.applications where store_id=st and request_key=intake) then
        raise exception 'missing amount must not enter the queue';
      end if;
      continue;
    end if;
    if app is null or public.convert_pre_application(intake) is distinct from app then raise exception 'lost application'; end if;
    if not exists(select from public.applications a where a.id=app and status='submitted'
      and a.buyer_company is not distinct from case when category='company' then buyer end) then
      raise exception 'company not preserved';
    end if;
    if (select count(*) from public.application_documents where application_id=app and active)<>6
      or not exists(select from public.application_documents where application_id=app and active and object_path like '%/identity5.jpg')
      or not exists(select from public.application_documents where application_id=app and active and document_type=case when category='company' then 'other_income' else 'payslip' end)
      or (select count(distinct statement_month) from public.application_documents where application_id=app
         and active and document_type='bank_statement' and statement_month>=ref_day-interval '3 months' and statement_month<ref_day)<>3 then
      raise exception 'missing or stale documents for %',category;
    end if;
    begin
      perform public.register_upload_session_file(sid,'identity',path||'late','image/jpeg',750);
      raise exception 'replacement accepted after conversion';
    exception when sqlstate 'P0U01' then null;
    end;
  end loop;
end $$;

-- Same unit resumes the unpriced form and submits it through the regular store flow.
select set_config('request.jwt.claims',jsonb_build_object('role','authenticated','aal','aal2','sub',current_setting('qa.online.user'))::text,true);
set local role authenticated;
select public.set_pre_application_status(current_setting('qa.online.unpriced')::uuid, 'opened');
select set_config('qa.online.manual', public.save_store_application_draft(
  current_setting('qa.online.unpriced')::uuid,
  '{"cpf":"11144477735","full_name":"Intake QA","phone":"11999999999","email":"handoff@example.invalid"}',
  jsonb_build_object('proposed_sale_amount_cents',80000,'proposed_entry_cents',0,'proposed_installment_count',2,
    'proposed_installment_cents',44000,'proposed_payment_frequency','monthly','proposed_first_due_on',current_date+30,'customer_waiting',false),
  '[]'::jsonb)::text,true);
reset role;
insert into storage.objects(bucket_id,name)
  select 'application-documents',current_setting('qa.online.store')||'/'||current_setting('qa.online.manual')||'/'||file
  from unnest(array['identity.pdf','address.pdf','payslip.pdf','bank_statement.pdf']) file;
set local role authenticated;
do $$
declare
  draft uuid:=current_setting('qa.online.manual')::uuid;
  intake uuid:=current_setting('qa.online.unpriced')::uuid;
  prefix text:=current_setting('qa.online.store')||'/'||draft::text||'/';
  manifest jsonb;
begin
  select jsonb_agg(jsonb_build_object('document_type',kind,'file_name',kind||'.pdf','mime_type','application/pdf',
    'file_size_bytes',500,'object_path',prefix||kind||'.pdf',
    'statement_month',case when kind='bank_statement' then '2026-10-01' end,
    'additional_statement_months',case when kind='bank_statement' then array['2026-09-01','2026-08-01'] else '{}'::text[] end))
    into manifest from unnest(array['identity','address','payslip','bank_statement']) kind;
  perform public.submit_application(draft,manifest);
  perform public.submit_application(draft,manifest);
  if not exists(select from public.pre_applications p join public.applications a on a.id=p.application_id
    where p.id=intake and p.application_id=draft and a.request_key=p.id and p.status='converted' and a.status='submitted'
    and a.proposed_sale_amount_cents=80000) then raise exception 'manual handoff not linked'; end if;
end $$;
reset role;
