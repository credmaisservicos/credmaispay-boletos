# Arquitetura da informação

| Perfil | Estrutura atual | Estrutura proposta |
| --- | --- | --- |
| Loja desktop | Atendimento, Clientes, Operação da loja, Financeiro, Minha loja. Diretório Todos os módulos; Solicitações tem abas Solicitações e Fichas online | Início, Solicitações, Fichas online e Clientes nas entradas de balcão. Vender a prazo via Nova solicitação. Consultas em Clientes. Agenda, orçamentos, estoque, vendas pagas e pós-venda em Operação. Recebimentos e caixa para perfis autorizados. Minha loja para unidade, conta, ajuda, equipe aplicável e ajustes |
| Loja móvel | Início, Solicitações, Clientes, Mais | Manter quatro destinos. Fichas online aparece como atalho de Atendimento e nas pendências de Início. Links de origem preservam filtros, paginação e unidade |
| Operador | Hoje, Análise de crédito, Cobrança, Financeiro, Lojas e vendas, Captação, Resultados e Sistema. O shell dá prioridade ao papel | Entrada pós-login por papel. Caixa de entrada para pendências e atendimento. Fila para analista, Conciliação e Antecipações para financeiro. Manter Lojas e vendas, Relatórios e Configurações com acesso direto. Priorizar até três destinos móveis e Mais |
| Cliente | Início, Pagamentos, Compras, Conta. Conta reúne segurança, documentos, ajuda e planejamento. Acesso rápido em Início | Quatro abas. Início com próxima obrigação, recibos e atendimento. Pagamentos com comprovantes e negociação. Compras com contrato e entrega. Conta com dados, avisos e segurança, mantendo acesso a documentos e suporte |
| Rua | Início, Agenda, Contatos, Metas, Comissões | Mesma estrutura. Nova ficha é ação de Início. Protocolo liga ao acompanhamento autorizado após envio |

Reaproveitar o menu, o diretório e a busca orientados pelos mesmos metadados de loja. O recorte por papel continua decisivo na visibilidade do operador, e o servidor continua validando URLs acessadas diretamente. Manter nomes constantes entre menu móvel, desktop e busca. [Menu da loja](../../src/lib/store/navigation.ts) · [Shell](../../src/components/app-shell.tsx#L136) · [Cliente](../../src/app/cliente/(app)/customer-nav.tsx) · [Rua](../../src/app/rua/field-nav.tsx).

## Decisões de alcance

- A opção “Mais opções” já preserva a entrada ativa e evita concentrar todas as abas no mobile. Criar um índice raso de Relatórios somente se as tarefas de Financeiro, Saúde das lojas e Atendimento tiverem desvios de descoberta. Configurações já tem busca, categorias em coluna única e compatibilidade legada.
- Retirar Ranking e Mural da experiência inicial depende de todos os pontos de entrada, incluindo Início. A equipe legada de unidade única precisa de entrada quando aplicável.
- Indicadores de Início voltados à ação incluem propostas aguardando dados, cliente no balcão, recebimento em espera e próximo compromisso. Resultados por período e comparações pertencem aos relatórios.
- Evitar menu universal e duplicação de destinos em níveis sucessivos. Preferir links contextuais entre venda, contrato, entrega, cobrança e atendimento quando a entidade e sua permissão já estão estabelecidas.
