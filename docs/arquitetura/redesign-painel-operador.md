# Redesign do painel administrativo

## Escopo

O escopo é o painel de operação em `admin.credcompras.com` (`src/app/operador`): 113 rotas de tela, incluindo 27 rotas de configurações. O painel da loja e o app do cliente mantêm shells e jornadas separados. A interface e os componentes visuais do operador serão refeitos; apenas autenticação, autorização por função, RLS, consultas, regras, ações e integrações CredMais serão preservadas como comportamento.

## Referências de interface

- [ShadcnStore Chronicle](https://github.com/shadcnstore/shadcn-dashboard-landing-template): usar a hierarquia do shell, navegação agrupada, cabeçalhos de página, tabelas e estados; a fonte é MIT. A interface CredMais mantém seus próprios tokens e marca.
- [Square UI](https://github.com/zerostaticthemes/square-ui): usar como referência visual para dashboards, filas de tarefas, tabelas com busca/filtros e layouts de operação. Adaptar os padrões sem copiar arquivos do template para este repositório público.
- A identidade atual do operador continua monocromática, com o azul de destaque já definido nos tokens. Densidade, contraste, estados e foco por teclado seguem a base local do Chronicle/Shadcn.
- Direção de referência: navegação agrupada e hierarquia do Chronicle; filas, busca e tabelas operacionais do Square UI. O MCP Refero não está disponível por assinatura expirada; foram usados os templates indicados pelo usuário e as capturas reais anexadas.

## Regra do redesenho

As telas e os componentes visuais anteriores do operador não servem de base para as telas novas. A recriação deve substituir o JSX de apresentação, os componentes de interface e os estilos de cada rota. Pode manter consultas, validações, permissões, server actions, contratos de dados e integrações existentes, mas a camada visual nova não importa componentes de página ou de apresentação antigos. Componentes compartilhados entre telas novas devem pertencer à nova biblioteca do operador.

Uma rota só conta como migrada quando sua hierarquia, formulários, listas, estados e ações foram compostos com a interface nova. Ajustes globais de CSS sobre classes antigas e a troca do shell, sem reconstruir o conteúdo da rota, não contam como conclusão.

## Padrões do redesign

1. Cada tela tem título e contexto claros, ação principal no cabeçalho e ações secundárias agrupadas.
2. Resumos mostram somente métricas que ajudam a priorizar ou decidir; a lista principal ocupa a largura disponível.
3. Busca e filtros ficam em uma faixa previsível; filtros menos usados e evidências ficam recolhidos até serem necessários.
4. Detalhes de registros usam hierarquia consistente, com dados de identificação, situação, histórico e ações claramente separados.
5. Formulários de configuração agrupam campos por assunto, explicam o efeito das opções e preservam confirmações para ações irreversíveis.
6. Estados vazios, carregamento, erro, foco de teclado e largura móvel são definidos em cada família de telas.

## Ordem de migração

1. Shell do operador, navegação e componentes compartilhados.
2. Trabalho diário: caixa, fila, análise, solicitações e fichas online.
3. Crédito e clientes: consultas, restrições, pré-aprovados, cadastro e identidade.
4. Lojas e equipe: cadastro, operação, permissões, contratos e configurações.
5. Financeiro, cobrança e pós-venda: conciliação, repasses, mensalidades, vendas e recuperação.
6. Atendimento, relatórios, segurança e ferramentas administrativas restantes.

Cada etapa mapeia suas rotas antes da edição e monta telas novas a partir dos dados, permissões e operações existentes. Uma página só fecha quando sua hierarquia e ações estão claras e os elementos dispensáveis foram removidos. A publicação segue o fluxo de release do projeto após lint, tipos, build e revisão visual.

## Critérios de conclusão

- As 113 rotas em `src/app/operador/**/page.tsx` estão classificadas por jornada e reconstruídas com a nova interface.
- Nenhuma rota de tela importa componentes visuais antigos do operador, e os estilos novos não dependem das classes visuais antigas.
- Todas as ações continuam submetidas ao mesmo papel, RLS, validação e server action; dados confidenciais mantêm o mesmo tratamento.
- As telas centrais, os formulários de configuração e os fluxos de detalhe foram conferidos em desktop e celular.
- Lint, tipos, build e inspeção visual passam antes da integração e publicação.

## Acompanhamento

- Arquivos de rota: 113; 111 exibem telas e 2 apenas redirecionam.
- Telas reconstruídas (111/111): todas as rotas listadas no checklist abaixo, exceto os dois aliases de redirecionamento.
- Aliases sem interface preservados: `feriados/page.tsx`, `page.tsx`.
- Nenhuma tela antiga entra na contagem de concluidas.

### Checklist por rota

- [x] `ajuda/page.tsx`
- [x] `analise/page.tsx`
- [x] `atendimentos/page.tsx`
- [x] `auditoria/page.tsx`
- [x] `avaliacoes/page.tsx`
- [x] `avisos-clientes/page.tsx`
- [x] `busca/page.tsx`
- [x] `cadastros-parecidos/page.tsx`
- [x] `caixa/page.tsx`
- [x] `cancelamentos/page.tsx`
- [x] `clientes/[id]/contatos/page.tsx`
- [x] `clientes/[id]/editar/page.tsx`
- [x] `clientes/page.tsx`
- [x] `cobranca-hoje/page.tsx`, `cobrancas/lembretes/page.tsx`, `cobrancas/lote/page.tsx`, `cobrancas/page.tsx`
- [x] `comunicados/page.tsx`
- [x] `conciliacao/asaas/page.tsx`, `conciliacao/page.tsx`
- [x] `configuracoes/aprovacao-automatica/page.tsx`
- [x] `configuracoes/atendimento/page.tsx`
- [x] `configuracoes/avisos/page.tsx`
- [x] `configuracoes/cobranca/page.tsx`
- [x] `configuracoes/comissoes-rua/page.tsx`
- [x] `configuracoes/consultas/page.tsx`
- [x] `configuracoes/contato/page.tsx`
- [x] `configuracoes/contrato/page.tsx`
- [x] `configuracoes/contratos-loja/encerramento/page.tsx`, `configuracoes/contratos-loja/page.tsx`
- [x] `configuracoes/contratos-loja/filiais/page.tsx`
- [x] `configuracoes/descontos/page.tsx`
- [x] `configuracoes/documentos/page.tsx`
- [x] `configuracoes/feriados/page.tsx`
- [x] `configuracoes/funcoes-em-teste/page.tsx`
- [x] `configuracoes/gestao/page.tsx`
- [x] `configuracoes/historico/page.tsx`
- [x] `configuracoes/indicacoes/page.tsx`
- [x] `configuracoes/integracoes/page.tsx`
- [x] `configuracoes/ofertas/page.tsx`
- [x] `configuracoes/page.tsx`
- [x] `configuracoes/parcelamento/page.tsx`
- [x] `configuracoes/repasses/page.tsx`
- [x] `configuracoes/tarifas/page.tsx`
- [x] `configuracoes/taxas/page.tsx`
- [x] `configuracoes/uso-do-produto/page.tsx`
- [x] `configuracoes/validade/page.tsx`
- [x] `consultas/[id]/page.tsx`
- [x] `consultas/page.tsx`
- [x] `conta/page.tsx`
- [x] `contatos-invalidos/page.tsx`
- [x] `contratos/page.tsx`
- [x] `custos/page.tsx`
- [x] `demonstracao/page.tsx`
- [x] `entregas/page.tsx`
- [x] `equipe/cobranca/page.tsx`
- [x] `equipe/funcoes/page.tsx`
- [x] `equipe/page.tsx`
- [x] `fechamento/page.tsx`
- [-] `feriados/page.tsx`
- [x] `fichas/page.tsx`
- [x] `fila/page.tsx`
- [x] `financeiro/aprovacoes/page.tsx`
- [x] `financeiro/contas-pix/page.tsx`
- [x] `financeiro/page.tsx`
- [x] `funcoes/page.tsx`
- [x] `funil-comercial/page.tsx`
- [x] `identidade/page.tsx`
- [x] `indicacoes/page.tsx`
- [x] `indicadores/page.tsx`
- [x] `materiais/page.tsx`
- [x] `mensagens/page.tsx`
- [x] `mensalidades/page.tsx`
- [x] `mensalidades/revisao/page.tsx`
- [x] `movimentacoes/page.tsx`
- [x] `notificacoes/page.tsx`
- [-] `page.tsx`
- [x] `painel/page.tsx`
- [x] `pendencias/page.tsx`
- [x] `pos-venda/page.tsx`
- [x] `pre-aprovados/page.tsx`
- [x] `prospeccao/page.tsx`
- [x] `relatorios/atendimentos/page.tsx`
- [x] `relatorios/montar/page.tsx`
- [x] `relatorios/page.tsx`
- [x] `relatorios/recebimentos/page.tsx`
- [x] `renegociacoes/[id]/page.tsx`
- [x] `repasses/page.tsx`
- [x] `respostas/page.tsx`
- [x] `restricoes/page.tsx`
- [x] `rua/page.tsx`
- [x] `safra/page.tsx`
- [x] `saude/page.tsx`
- [x] `saude-lojas/page.tsx`
- [x] `seguranca/page.tsx`
- [x] `solicitacoes/[id]/page.tsx`
- [x] `solicitacoes/page.tsx`
- [x] `suporte/[id]/page.tsx`
- [x] `suporte/page.tsx`
- [x] `tarefas/page.tsx`
- [x] `tesouraria/page.tsx`
- [x] `tv/page.tsx`
- [x] `vencidas/page.tsx`
- [x] `vendas/page.tsx`
- [x] `whatsapp/page.tsx`
