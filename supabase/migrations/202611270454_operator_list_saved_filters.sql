alter table public.operator_saved_filters drop constraint operator_saved_filters_page_check;
alter table public.operator_saved_filters add constraint operator_saved_filters_page_check
  check (page in ('fila','solicitacoes','cobrancas','vencidas','lojas'));

-- The existing authenticated insert grant also reaches these new pages through PostgREST.
alter table public.operator_saved_filters add constraint operator_list_saved_filters_selection_check
  check (case when page in ('fila','solicitacoes') then true else
    name = left(encode(extensions.digest(query,'sha256'),'hex'),40) and right(query,1) <> '&' and
    case page
      when 'cobrancas' then
        query ~ '^(filtro=(sem-boleto|vencidas|semana|pagas|todas)(&|$))?(loja=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(&|$))?(dia=[0-9]{4}-[0-9]{2}-[0-9]{2})?$'
        and case when query ~ '(^|&)dia=' then substring(query from 'dia=([0-9-]+)$')::date is not null else true end
      when 'vencidas' then
        query ~ '^(faixa=(ate-7|8-30|mais-30)(&|$))?(loja=[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})?$'
      when 'lojas' then
        query ~ '^(filtro=(atencao|bloqueadas|semconta|incompleto|vencido|semvendas|inativas)(&|$))?(ordem=(atencao|vendido|atraso|abertas))?$'
      else false
    end
  end);
