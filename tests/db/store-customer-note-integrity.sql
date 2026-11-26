-- Run only in the isolated SQL test database; the runner rolls this fixture back.
do $$declare k text; begin
  for k in select unnest(array['store_a','store_b','user_a','user_b','customer_a','customer_b','note']) loop
    perform set_config('qa.note.'||k,gen_random_uuid()::text,true);
  end loop;
end$$;

insert into auth.users(id,email) values
  (current_setting('qa.note.user_a')::uuid,current_setting('qa.note.user_a')||'@example.invalid'),
  (current_setting('qa.note.user_b')::uuid,current_setting('qa.note.user_b')||'@example.invalid');
insert into public.stores(id,name,slug) values
  (current_setting('qa.note.store_a')::uuid,'Notes A','notes-a-'||current_setting('qa.note.store_a')),
  (current_setting('qa.note.store_b')::uuid,'Notes B','notes-b-'||current_setting('qa.note.store_b'));
insert into public.user_memberships(user_id,store_id,role) values
  (current_setting('qa.note.user_a')::uuid,current_setting('qa.note.store_a')::uuid,'store_admin'),
  (current_setting('qa.note.user_b')::uuid,current_setting('qa.note.store_b')::uuid,'store_admin');
insert into public.customers(id,store_id,full_name,cpf,phone,email,created_by) values
  (current_setting('qa.note.customer_a')::uuid,current_setting('qa.note.store_a')::uuid,'Notes A','19100000146','','',current_setting('qa.note.user_a')::uuid),
  (current_setting('qa.note.customer_b')::uuid,current_setting('qa.note.store_b')::uuid,'Notes B','19100000272','','',current_setting('qa.note.user_b')::uuid);
insert into public.store_customer_notes(id,store_id,customer_id,kind,body,created_by)
values(current_setting('qa.note.note')::uuid,current_setting('qa.note.store_a')::uuid,current_setting('qa.note.customer_a')::uuid,'nota','Original',current_setting('qa.note.user_a')::uuid);

select set_config('request.jwt.claims',jsonb_build_object('aal','aal2','sub',current_setting('qa.note.user_a'),'role','authenticated')::text,true);
select set_config('request.headers',jsonb_build_object('x-active-store',current_setting('qa.note.store_a'))::text,true);
set local role authenticated;
do $$declare denied boolean:=false; begin
  begin
    insert into public.store_customer_notes(store_id,customer_id,kind,body,created_by)
    values(current_setting('qa.note.store_a')::uuid,current_setting('qa.note.customer_b')::uuid,'nota','Cross store',current_setting('qa.note.user_a')::uuid);
  exception when insufficient_privilege or foreign_key_violation then denied:=true;
  end;
  if not denied then raise exception 'cross-store note insert was allowed'; end if;

  denied:=false;
  begin update public.store_customer_notes set customer_id=current_setting('qa.note.customer_b')::uuid where id=current_setting('qa.note.note')::uuid;
  exception when insufficient_privilege or foreign_key_violation then denied:=true;
  end;
  if not denied then raise exception 'note customer reassignment was allowed'; end if;

  denied:=false;
  begin update public.store_customer_notes set created_by=current_setting('qa.note.user_b')::uuid where id=current_setting('qa.note.note')::uuid;
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'note authorship reassignment was allowed'; end if;

  denied:=false;
  begin insert into public.store_customer_notes(store_id,customer_id,kind,body,created_by,created_at)
    values(current_setting('qa.note.store_a')::uuid,current_setting('qa.note.customer_a')::uuid,'nota','Backdated',current_setting('qa.note.user_a')::uuid,'2000-01-01');
  exception when insufficient_privilege then denied:=true;
  end;
  if not denied then raise exception 'caller-controlled note timestamp was allowed'; end if;

  insert into public.store_customer_notes(store_id,customer_id,kind,body,created_by)
  values(current_setting('qa.note.store_a')::uuid,current_setting('qa.note.customer_a')::uuid,'nota','Valid insert',current_setting('qa.note.user_a')::uuid);
  update public.store_customer_notes set body='Valid update',done=true where id=current_setting('qa.note.note')::uuid;
  if not exists(select 1 from public.store_customer_notes where id=current_setting('qa.note.note')::uuid and body='Valid update' and done) then
    raise exception 'valid customer note update failed';
  end if;
end$$;

do $$
declare
  v_id uuid := current_setting('qa.note.note')::uuid;
  v_old timestamptz;
  v_new timestamptz;
begin
  select done_changed_at into v_old from public.store_customer_notes where id = v_id;
  if v_old is null then raise exception 'note completion has no revision'; end if;
  if has_column_privilege('authenticated', 'public.store_customer_notes', 'done_changed_at', 'update') then
    raise exception 'note revision is writable by the client';
  end if;
  update public.store_customer_notes set done = false where id = v_id and done and done_changed_at = v_old;
  if not found then raise exception 'valid undo was rejected'; end if;
  update public.store_customer_notes set done = true where id = v_id returning done_changed_at into v_new;
  if v_new is null or v_new = v_old then raise exception 'second completion reused revision'; end if;
  update public.store_customer_notes set done = false where id = v_id and done and done_changed_at = v_old;
  if found then raise exception 'stale undo reopened another completion'; end if;
end $$;
reset role;

do $$begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conrelid='public.store_customer_notes'::regclass
      and conname='store_customer_notes_customer_same_store'
      and convalidated
  ) then raise exception 'customer-note tenant constraint was not validated'; end if;
end$$;
