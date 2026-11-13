-- CredMaisPay/Ágil is the creditor; the store sells the product (product decision 2026-11-12).
-- Only future contracts use this version. Existing pending and accepted texts are never rewritten here.
create or replace function private.render_contract(p_sale_id uuid)
returns table(version integer, body text)
language plpgsql stable security definer set search_path = '' as $function$
declare
  v_template public.contract_templates;
  v_sale public.sales;
  v_text text;
  v_dues text;
  v_rate numeric;
begin
  select * into v_template from public.contract_templates order by version desc limit 1;
  if not found then return; end if;
  select * into v_sale from public.sales where id = p_sale_id;
  select string_agg(i.installment_number || 'ª parcela: ' || to_char(i.due_on, 'DD/MM/YYYY') || ' - ' || private.brl(i.amount_cents), E'\n' order by i.installment_number)
    into v_dues from public.installments i where i.sale_id = v_sale.id;
  v_rate := coalesce(private.effective_monthly_rate(p_sale_id), 0);
  select
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
    v_template.body,
    '{{cliente}}', c.full_name),
    '{{cpf}}', regexp_replace(c.cpf, '(\d{3})(\d{3})(\d{3})(\d{2})', '\1.\2.\3-\4')),
    '{{endereco_cliente}}', coalesce(nullif(concat_ws(', ', nullif(trim(c.address_line), ''),
      case when nullif(trim(c.address_line), '') is not null then coalesce(nullif(trim(c.address_number), ''), 's/n') end,
      nullif(trim(c.address_complement), ''), nullif(trim(c.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(c.city), ''), nullif(trim(c.state), '')), ''),
      case when nullif(trim(c.postal_code), '') is not null then 'CEP ' || regexp_replace(c.postal_code, '(\d{5})(\d{3})', '\1-\2') end), ''), 'Endereço não informado')),
    '{{loja}}', coalesce(nullif(st.legal_name, ''), st.name)),
    '{{documento_loja}}', private.person_document(st.person_type, st.cnpj, st.owner_cpf)),
    '{{endereco_loja}}', coalesce(nullif(concat_ws(', ', nullif(trim(st.address_line), ''), nullif(trim(st.address_number), ''),
      nullif(trim(st.address_complement), ''), nullif(trim(st.neighborhood), ''),
      nullif(concat_ws('/', nullif(trim(st.city), ''), nullif(trim(st.state), '')), '')), ''), 'Endereço não informado')),
    '{{protocolo}}', a.protocol),
    '{{produto}}', coalesce(nullif(a.sale_description, ''), 'Compra no crediário')),
    '{{valor_venda}}', private.brl(v_sale.sale_amount_cents)),
    '{{entrada}}', private.brl(v_sale.entry_cents)),
    '{{valor_financiado}}', private.brl(v_sale.sale_amount_cents - v_sale.entry_cents)),
    '{{acrescimo_total}}', private.brl(greatest(v_sale.total_installments_cents - (v_sale.sale_amount_cents - v_sale.entry_cents), 0))),
    '{{total_a_prazo}}', private.brl(v_sale.entry_cents + v_sale.total_installments_cents)),
    '{{taxa_mensal}}', private.rate_text(v_rate)),
    '{{taxa_anual}}', private.rate_text(power(1 + v_rate, 12) - 1)),
    '{{parcelas}}', v_sale.installment_count::text),
    '{{frequencia}}', case v_sale.payment_frequency when 'weekly' then 'semanal' when 'fortnightly' then 'quinzenal' else 'mensal' end),
    '{{total_parcelas}}', private.brl(v_sale.total_installments_cents)),
    '{{vencimentos}}', coalesce(v_dues, '')),
    '{{multa}}', private.pct(s.late_fee_bps)),
    '{{juros}}', private.pct(s.late_interest_monthly_bps) || ' ao mês'),
    '{{credora}}', coalesce(nullif(s.beneficiary_legal_name, ''), 'CredMaisPay')),
    '{{documento_credora}}', coalesce('CNPJ ' || nullif(regexp_replace(s.beneficiary_cnpj, '([0-9A-Z]{2})([0-9A-Z]{3})([0-9A-Z]{3})([0-9A-Z]{4})([0-9]{2})', '\1.\2.\3/\4-\5'), ''), 'CNPJ não informado')),
    '{{endereco_credora}}', coalesce(nullif(s.beneficiary_address, ''), 'Endereço não informado')),
    '{{contato_credora}}', coalesce(nullif(concat_ws(' · ', nullif(s.support_phone, ''), nullif(s.support_email, '')), ''), 'Canais informados no carnê')),
    '{{data}}', to_char((now() at time zone 'America/Sao_Paulo')::date, 'DD/MM/YYYY'))
  into v_text
  from public.applications a
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = v_sale.store_id
  cross join public.platform_settings s
  where a.id = v_sale.application_id and s.singleton;
  version := v_template.version;
  body := v_text;
  return next;
end; $function$;

lock table public.contract_templates in share row exclusive mode;
insert into public.contract_templates(version, body)
select coalesce(max(version), 0) + 1, $template$TERMO DE COMPRA E CRÉDITO
Protocolo: {{protocolo}} | Data: {{data}}

CREDORA — CREDMAISPAY: {{credora}}, {{documento_credora}}. Endereço: {{endereco_credora}}. Atendimento: {{contato_credora}}.

LOJA VENDEDORA: {{loja}}, {{documento_loja}}. Endereço: {{endereco_loja}}.

CLIENTE: {{cliente}}, CPF {{cpf}}. Endereço: {{endereco_cliente}}.

1. COMPRA E CRÉDITO
A LOJA vende ao CLIENTE o produto ou serviço: {{produto}}. A CREDORA concede o crédito descrito neste termo e recebe os pagamentos. A LOJA é responsável pela venda, entrega, garantia e troca do produto, conforme os direitos do consumidor.

2. VALORES E CONDIÇÕES
Preço à vista da compra: {{valor_venda}}
Entrada: {{entrada}}
Valor financiado: {{valor_financiado}}
Acréscimo total do parcelamento: {{acrescimo_total}}
Taxa efetiva: {{taxa_mensal}} ao mês e {{taxa_anual}} ao ano.
Custo efetivo total (CET): {{taxa_anual}} ao ano, composto pelo acréscimo indicado, sem outras tarifas para o CLIENTE.
Quantidade de parcelas: {{parcelas}} | Frequência: {{frequencia}}
Total das parcelas: {{total_parcelas}}
TOTAL A PAGAR, INCLUINDO A ENTRADA: {{total_a_prazo}}

3. VENCIMENTOS
{{vencimentos}}

4. COMO PAGAR
As parcelas são pagas à CREDORA por boleto ou Pix disponibilizados no carnê e nos canais oficiais. A entrada é paga pela opção disponibilizada na compra, inclusive cartão quando habilitado. O pagamento à CREDORA quita a obrigação correspondente após a confirmação financeira. Se não receber a cobrança, solicite-a antes do vencimento. As tarifas do provedor de pagamento são custo da CREDORA e não aumentam a dívida do CLIENTE.

5. EM CASO DE ATRASO
Sobre a parcela vencida incidem multa de {{multa}} e juros de {{juros}}, proporcionais aos dias de atraso. Após 30 dias, as parcelas seguintes podem ser cobradas antecipadamente, com desconto proporcional do acréscimo. A inclusão do nome em cadastros de proteção ao crédito depende de aviso prévio e das regras aplicáveis. A cobrança deve ocorrer sem constrangimento.

6. PAGAMENTO ANTECIPADO E DIREITOS
O CLIENTE pode antecipar parcelas ou quitar o saldo, com redução proporcional do acréscimo. Compras realizadas fora do estabelecimento comercial, inclusive pela internet, telefone ou em domicílio, podem ser desfeitas em até 7 dias, conforme o direito de arrependimento. Permanecem preservados os direitos relativos à entrega, garantia e troca.

7. COMUNICAÇÃO E DADOS PESSOAIS
Os dados do CLIENTE são utilizados para análise, formalização, atendimento e cobrança desta operação, conforme a Política de Privacidade e a LGPD. Os contatos cadastrados podem receber lembretes e avisos desta compra por WhatsApp, SMS, e-mail e telefone. Para dúvidas, correção de dados ou exercício dos seus direitos, utilize os canais de atendimento da CREDORA.

8. ACEITE ELETRÔNICO
Antes de aceitar, o CLIENTE deve ler o termo completo e conferir os valores e vencimentos. O aceite é registrado pela confirmação das condições e do nome completo no link pessoal ou aplicativo. São vinculados ao documento a data, a hora, o IP, a versão e o código de integridade do texto. Aceitar este termo não realiza um pagamento. O CLIENTE pode baixar uma cópia em PDF. Fica assegurado o foro do domicílio do CLIENTE.$template$
from public.contract_templates;
