# Matriz de rotas do painel administrativo

Esta matriz registra as 115 rotas da tabela de `inventario.md`, com os caminhos conferidos contra os arquivos versionados em `src/app/operador`. “Preservada e testada” indica que a rota não recebeu mudança específica na etapa indicada e que os testes gerais ou de fluxo existentes a cobrem; quando não há prova específica, isso é dito na observação. Etapas 2–5 seguem os commits publicados em `origin/melhoria/admin-pc-unico`; etapas 6–8 seguem os commits e relatórios deste trabalho.

| Rota | Módulo | Etapa | Situação | Evidência | Observação |
|---|---|---:|---|---|---|
| `/operador` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | Rota do grupo inicial. |
| `/operador/caixa` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/busca` | Entrada, busca e trabalho do dia | 2 | alterada | `eb88395a` | Busca e atalhos no operador único. |
| `/operador/pendencias` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/tarefas` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/notificacoes` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/ajuda` | Entrada, busca e trabalho do dia | 2 | alterada | `2071d0a0` | Ajuda do operador único. |
| `/operador/conta` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/demonstracao` | Entrada, busca e trabalho do dia | 1 | preservada e testada | sem evidência específica | — |
| `/operador/fila` | Crédito, análise e aceite | 3–4 | alterada | `ba3e02f6`, `bd1f4d0e`, `68c3b0d8`, `tests/admin-gestao-etapa8.test.mjs` | Operador único, pendências contratuais, filtro Todas, seis colunas e limite de sequência 10.000. |
| `/operador/fichas` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | Fluxo existente preservado e coberto por testes. |
| `/operador/analise` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | Análise e decisão existentes cobertas por testes. |
| `/operador/solicitacoes` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/solicitacoes/[id]` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/consultas` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/consultas/[id]` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/pre-aprovados` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/restricoes` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | — |
| `/operador/identidade` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | Identidade preservada e coberta pelos testes existentes. |
| `/operador/contratos` | Crédito, análise e aceite | 5 | preservada e testada | sem evidência específica | Contratos e aceite preservados e cobertos pelos testes existentes. |
| `/operador/clientes` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | CPF e anexos protegidos. |
| `/operador/cpf/r/[ref]` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | CPF/anexos via fluxo autorizado. |
| `/operador/clientes/[id]/editar` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/clientes/[id]/contatos` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/cadastros-parecidos` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Duplicidades preservam histórico. |
| `/operador/contatos-invalidos` | Clientes e qualidade cadastral | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/cobranca-hoje` | Cobrança e negociação | 6 | preservada e testada | sem evidência específica | — |
| `/operador/cobrancas` | Cobrança e negociação | 6 | preservada e testada | sem evidência específica | — |
| `/operador/vencidas` | Cobrança e negociação | 6 | alterada | `tests/admin-gestao-etapa8.test.mjs` | Datas contratual e efetiva preservadas com rótulos. |
| `/operador/cobrancas/lembretes` | Cobrança e negociação | 6 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Prévia e elegibilidade antes da ação. |
| `/operador/cobrancas/lote` | Cobrança e negociação | 6 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Prévia e elegibilidade antes da ação. |
| `/operador/renegociacoes/[id]` | Cobrança e negociação | 6 | preservada e testada | sem evidência específica | — |
| `/operador/equipe/cobranca` | Cobrança e negociação | 6 | preservada e testada | sem evidência específica | — |
| `/operador/financeiro` | Financeiro, caixa e repasses | 6 | alterada | `99d0d745`, teste de composição | Total usa componentes carregados e valores em centavos; não apresenta exemplo fixo. |
| `/operador/financeiro/recebimentos` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/conciliacao` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/conciliacao/asaas` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/financeiro/aprovacoes` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/repasses` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | Estados e destinos mascarados cobertos por testes do fluxo. |
| `/operador/financeiro/contas-pix` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/tesouraria` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/movimentacoes` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/custos` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/fechamento` | Financeiro, caixa e repasses | 6 | pendente | sem evidência específica | Em andamento por outro trabalhador; precisa de action server e RPC idempotente. |
| `/operador/mensalidades` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/mensalidades/revisao` | Financeiro, caixa e repasses | 6 | preservada e testada | sem evidência específica | — |
| `/operador/lojas` | Lojas, vendas e operações comerciais | 7 | alterada | `tests/admin-rede-etapa7.test.mjs` | Busca CNPJ e vínculo existente antes de iniciar cadastro. |
| `/operador/lojas/[id]` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/lojas/[id]/cadastro` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/lojas/nova` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Cadastro direto distinto da fila de parceiro. |
| `/operador/lojas/cadastros` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Fila de parceiro distinta do cadastro direto. |
| `/operador/lojas/cadastros/[id]` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/vendas` | Lojas, vendas e operações comerciais | — | preservada e testada | sem evidência específica | Fora do escopo da etapa 7. |
| `/operador/pos-venda` | Lojas, vendas e operações comerciais | — | preservada e testada | sem evidência específica | Fora do escopo da etapa 7. |
| `/operador/cancelamentos` | Lojas, vendas e operações comerciais | 7 | alterada | `34892936`, `tests/admin-rede-etapa7.test.mjs` | Status rotulados; contratos e parcelas consultados só para solicitação selecionada. |
| `/operador/funil-comercial` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Estados comerciais sem virar aprovação de crédito. |
| `/operador/prospeccao` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/rua` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Revisão não libera comissão. |
| `/operador/indicacoes` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Indicação não equivale a crédito aprovado. |
| `/operador/saude-lojas` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Período e fonte explícitos; sem bloquear loja. |
| `/operador/avaliacoes` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/materiais` | Lojas, vendas e operações comerciais | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Materiais e documentos não removidos. |
| `/operador/atendimentos` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/suporte` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Origem, lista e filtros preservados. |
| `/operador/suporte/[id]` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Histórico e retorno ao contexto preservados. |
| `/operador/entregas` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/mensagens` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Escolher/visualizar template não envia; audiência e prévia antes de envio. |
| `/operador/respostas` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Template preenche rascunho. |
| `/operador/whatsapp` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | Conexão/erros sem credenciais; sem desconexão automática. |
| `/operador/comunicados` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/avisos-clientes` | Atendimento e comunicação | 7 | preservada e testada | `tests/admin-rede-etapa7.test.mjs` | — |
| `/operador/painel` | Gestão, resultados e relatórios | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | — |
| `/operador/tv` | Gestão, resultados e relatórios | 2 | alterada | `34b7da48` | Redirecionamento para painel do operador. |
| `/operador/indicadores` | Gestão, resultados e relatórios | 8 | alterada | `b2601d33`, `tests/admin-gestao-etapa8.test.mjs` | Erro de leitura impede métricas zeradas. |
| `/operador/indicadores/risco` | Gestão, resultados e relatórios | 8 | alterada | `b2601d33`, `tests/admin-gestao-etapa8.test.mjs` | Erro de leitura impede métricas zeradas. |
| `/operador/safra` | Gestão, resultados e relatórios | 8 | preservada e testada | sem evidência específica | — |
| `/operador/relatorios` | Gestão, resultados e relatórios | 8 | alterada | `b2601d33`, `c4641d9a`, `tests/operator-data-presentation.test.mjs` | Erros explícitos e carteira indisponível não aparece como zero. |
| `/operador/relatorios/montar` | Gestão, resultados e relatórios | 8 | alterada | `83c1bd45`, `tests/admin-gestao-etapa8.test.mjs` | CPF oculto sem papel de crédito. |
| `/operador/relatorios/atendimentos` | Gestão, resultados e relatórios | 8 | preservada e testada | sem evidência específica | — |
| `/operador/relatorios/recebimentos` | Gestão, resultados e relatórios | 8 | preservada e testada | sem evidência específica | — |
| `/operador/equipe` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | 2FA preservado; desativar não apaga dados. |
| `/operador/equipe/funcoes` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | — |
| `/operador/funcoes` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | — |
| `/operador/seguranca` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | MFA e controles de segurança preservados. |
| `/operador/lgpd` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Privacidade e dados sensíveis conforme papel. |
| `/operador/auditoria` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Log continua somente leitura. |
| `/operador/saude` | Administração, segurança e auditoria | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | — |
| `/operador/configuracoes` | Configurações e regras de negócio | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Valores e flags não alterados. |
| `/operador/configuracoes/gestao` | Configurações e regras de negócio | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | — |
| `/operador/configuracoes/historico` | Configurações e regras de negócio | 8 | alterada | `ca16061b`, `tests/admin-gestao-etapa8.test.mjs` | Ação confirmada de desfazer mantida só para eventos e chaves reversíveis. |
| `/operador/configuracoes/aprovacao-automatica` | Configurações e regras de negócio | 8 | preservada e testada | `tests/admin-gestao-etapa8.test.mjs` | Nenhum valor/flag alterado. |
| `/operador/configuracoes/documentos` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/validade` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/contrato` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/contratos-loja` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/contratos-loja/filiais` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/contratos-loja/encerramento` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/cobranca` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/feriados` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/feriados` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/parcelamento` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/descontos` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/tarifas` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/taxas` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/repasses` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/comissoes-rua` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/indicacoes` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/atendimento` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/avisos` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/contato` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/consultas` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/integracoes` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | Estado de integrações não alterado. |
| `/operador/configuracoes/funcoes-em-teste` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/ofertas` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |
| `/operador/configuracoes/uso-do-produto` | Configurações e regras de negócio | 8 | preservada e testada | sem evidência específica | — |

## Pendências

- `financial_report` e `/operador/relatorios/exportar` aceitam somente `p_from` e `p_to`; os filtros de loja e segmento precisam de contrato de servidor que aplique o mesmo recorte à tela e à exportação.
- `/operador/fechamento` está em andamento; falta a action server e a RPC idempotente.
- Os cenários de navegador A01–A22 ainda precisam ser executados na Etapa 9.
