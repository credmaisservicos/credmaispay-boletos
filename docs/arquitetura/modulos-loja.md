# Responsabilidade dos módulos da loja

Cada operação tem uma tela dona. A Início pode resumir pendências e resultados; outras telas podem apontar para um registro relacionado, mas não devem repetir formulários, botões de criação ou controles de execução de outro módulo.

| Função | Tela responsável |
| --- | --- |
| Criar, revisar e acompanhar solicitações | Solicitações |
| Simular parcelas e comparar condições | Simulador |
| Verificar elegibilidade e convidar para nova compra | Recompra |
| Cadastrar e editar clientes; busca interna por CPF | Clientes |
| Consultar notas e comentários dos clientes | Avaliações |
| Cadastrar e editar produtos | Produtos |
| Registrar entradas, saídas e ajustes de quantidade | Produtos › Estoque |
| Consultar birô, saldo, preços e histórico de consultas | Consultas de crédito |
| Preparar e acompanhar orçamentos | Orçamentos |
| Registrar contatos e acompanhar retornos | Agenda |
| Consultar repasses, caixa e relatórios financeiros | Financeiro e seus módulos especializados |

## Regras de navegação

- Início mostra o que exige atenção hoje, indicadores resumidos e registros recentes. Não oferece atalhos para executar operações que pertencem a outro módulo.
- Busca e Ajuda localizam conteúdo e explicam fluxos. A execução acontece na tela dona.
- Uma tela pode abrir o registro relacionado para leitura ou continuidade do mesmo processo. Isso não autoriza criar uma segunda entrada para iniciar outro processo.
- A permissão continua sendo validada no servidor na tela dona e em cada ação; esconder um botão não substitui autorização.
- Ao adicionar uma ação, procurar primeiro sua tela responsável e evitar duplicá-la no menu global, Início ou módulos vizinhos.
