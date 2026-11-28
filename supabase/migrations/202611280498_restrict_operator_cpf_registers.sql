-- The operational finance role keeps its payment and collection views. These
-- registries support credit analysis and expose unmasked CPF and credit notes.
alter policy cpf_credit_limits_operator_read on public.cpf_credit_limits
  using ((select private.operator_can('credit')));
alter policy cpf_identity_links_read on public.cpf_identity_links
  using ((select private.operator_can('credit')));
alter policy cpf_preapprovals_operator_read on public.cpf_preapprovals
  using ((select private.operator_can('credit')));
alter policy cpf_restrictions_operator_read on public.cpf_restrictions
  using ((select private.operator_can('credit')));
