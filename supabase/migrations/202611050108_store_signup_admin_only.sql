-- Store registration records contain CNPJ, CPF, contact details and a private document path.
-- Match the existing admin-only review page and grant least-privilege access at the database boundary.
drop policy store_signup_invites_operator_read on public.store_signup_invites;
create policy store_signup_invites_admin_read on public.store_signup_invites for select to authenticated
  using ((select private.operator_can('admin')));

drop policy store_signup_requests_operator_read on public.store_signup_requests;
create policy store_signup_requests_admin_read on public.store_signup_requests for select to authenticated
  using ((select private.operator_can('admin')));
