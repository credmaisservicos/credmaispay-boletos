# Módulos comerciais e financeiros

## Operador

- **Custos e resultado**: despesas por competência, categoria e situação. As despesas são registros de gestão; marcar como paga não envia dinheiro. As tarifas registradas do Asaas pertencem à CredMaisPay e aparecem separadamente, sem descontar repasses.
- **Tesouraria Asaas**: consulta de saldo do provedor e compromissos internos. Saldo indisponível/configuração pendente nunca significa zero. Valores projetados não são saldo garantido; a página não realiza transferências.
- **Prospecção**: possíveis lojas, responsável, etapa e próximo retorno. A conversão comercial encaminha ao cadastro normal; não ativa uma loja nem concede acesso automaticamente.

Custos/tesouraria exigem financeiro ou administrador. Prospecção exige administrador.

## Loja

- **Orçamentos e oportunidades**: condições desejadas, validade e retorno comercial. A conversão cria um rascunho de proposta para revisão, documentos e autorização; não transfere aprovação nem aceite anterior.
- **Pós-venda**: histórico de entrega, troca e devolução. Uma anotação não altera dívida, estoque ou valores pagos. Cancelamentos financeiros continuam no fluxo autorizado existente.

Quem possui a permissão de vendas pode operar esses módulos na própria loja. O perfil caixa não ganha permissão de venda por causa dos novos menus.

## Cliente

- **Minha próxima compra**: registrar intenção em loja parceira, acompanhar o contato e desistir. É um pedido comercial; não representa limite aprovado nem promessa de financiamento.
- **Propor renegociação**: simulação em centavos, vinculada a compra própria, enviada para análise no atendimento. O operador define e aprova as condições finais. A simulação não altera a dívida e não substitui o contrato.

O cliente utiliza sua sessão nativa e vê apenas seus próprios registros.

## Equipe de rua

- **Agenda e oportunidades**: contatos, retornos, etapas e encaminhamento à ficha. Evitar documentos/CPF e dados sensíveis nas notas comerciais.
- **Metas e equipe**: acompanhamento por vendedor, distribuição de oportunidades pelo coordenador e retornos atrasados. Conversões reais dependem do vínculo com ficha e venda, não de marcar uma etapa manualmente.

Vendedor acessa a própria carteira autorizada. Coordenador acessa somente sua equipe; mudanças de equipe não transferem o acesso a toda a carteira anterior.

## Operação

- Nenhum módulo novo habilita o Asaas. A conta, a chave, o webhook e a homologação continuam necessários; seguir [Guia Asaas](integrations/asaas.md).
- Datas e valores devem ser conferidos antes de salvar. Indicadores financeiros distinguem realizado e previsto.
- Não excluir dados financeiros para corrigir uma etapa comercial. Usar os fluxos de cancelamento, conciliação ou atendimento existentes e preservar o histórico.