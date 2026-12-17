# Adoção do Chronicle no painel CredMais

## Fonte e licença

- Template: [ShadcnStore Chronicle](https://github.com/shadcnstore/shadcn-dashboard-landing-template), versão `v3.0.0`.
- Commit da cópia de referência no sandbox: `e624ee8fb7503aeee4c039aefea2d844ef671048`.
- Licença MIT e atribuição ShadcnStore: [`licenses/SHADCNSTORE-CHRONICLE-MIT.txt`](../../licenses/SHADCNSTORE-CHRONICLE-MIT.txt).
- Cópia integral de referência no sandbox: `/opt/credmais-sandbox/references/chronicle-v3`.

## Decisão visual

O Chronicle é a base visual principal e integral do painel da loja. A migração parte do shell, navegação, tokens, tipografia, componentes, tabelas, estados, formulários e responsividade do template; os módulos CredMais serão apresentados dentro desse sistema. O skin antigo da loja deve ser retirado à medida que cada grupo de telas migra. Não misturar os dois designs como resultado final.

As páginas de demonstração e dados de exemplo do Chronicle não são produto CredMais e não devem ser expostos no painel. Cada rota de negócio mantém seus próprios dados, ações e permissões do CredMais. O objetivo é portar a apresentação e os componentes adequados, não importar comportamentos de demonstração.

## Limites funcionais

- Manter autenticação, autorização no servidor, RLS, isolamento entre lojas, unidade ativa, consultas, Server Actions, APIs e integrações CredMais.
- Não substituir dados reais por fixtures do template.
- Manter a loja e o operador em shells separados; esta adoção começa pelo painel da loja.
- A função e a tela dona de cada operação seguem [`modulos-loja.md`](modulos-loja.md).
- A revisão e a prévia usam o sandbox. A promoção para produção segue o runbook de release após a validação e a autorização.

## Ordem de migração

1. Copiar e fixar a fonte completa do Chronicle e registrar a licença.
2. Migrar o shell da loja: navegação, cabeçalho, espaço de conteúdo, busca e comportamento responsivo, sem alterar os contratos de acesso.
3. Adotar tokens e componentes base do Chronicle; manter equivalência visual consistente entre rotas.
4. Portar todos os módulos CredMais da loja por grupos, removendo o skin antigo de cada grupo e mantendo os fluxos funcionais.
5. Validar navegação e fluxos de negócio, checks do projeto e capturas visuais no sandbox antes de avançar.

## Andamento em 10/12/2026

- Cópia integral do Chronicle v3.0.0 e referência MIT preservadas no sandbox.
- Primeira camada visual aplicada ao shell, cabeçalhos, ações de módulo, filtros, tabelas e estados compartilhados da loja.
- Prévia pública do sandbox atualizada até o commit `f07f75c9`; operador e produção não foram alterados.
- Navegador autenticado conferido em Início e Produtos, nas larguras 1440 px e 390 px. A largura do documento ficou dentro da viewport nas duas telas.
- Solicitações recebeu uma primeira adaptação: filtros, painel da lista, tabela e estados usam o acabamento Chronicle; os dados, as permissões e as ações existentes foram preservados.
- O diretório agrupa importação dentro de Clientes e Produtos. O Início mantém recebimentos em revisão visíveis para perfis financeiros.
- Corrigido o caminho do simulador para abrir uma solicitação com valor, entrada, parcelas e frequência; o convite comercial permanece no módulo Recompra.
- Testes Node: 1.842 passaram. Lint, typecheck e build passaram (327 rotas). A prévia permanece exclusiva do sandbox.
- A prévia atualizada foi conferida no navegador Orca em Solicitações (desktop): estado vazio, filtros e ação de nova solicitação carregaram sem erro.
- As referências dos módulos Clientes, Suporte e Configurações são telas do próprio Chronicle: painel lateral de usuário, conversa em duas colunas e perfil/preferências. Clientes agora abre uma prévia lateral a partir de um registro da lista, mantendo filtros e página e exibindo CPF e telefone mascarados; acesso à ficha completa e nova solicitação continuam sujeitos às permissões CredMais.
- Suporte recebeu um primeiro ajuste visual no painel de conversas. Ainda falta portar o módulo inteiro para a referência Bater papo; Configurações também continua pendente.
- A suíte Node passou com 1.843/1.843, lint e typecheck passaram, e o build gerou 327 rotas. A lista Clientes foi conferida na sandbox e mostrou o estado vazio da loja QA. O painel lateral tem cobertura automatizada, mas ainda não pôde ser conferido com registro visível nessa conta.
- A migração de todas as telas CredMais ainda está em andamento; o critério de conclusão deste documento não foi atingido.

## Configurações no sandbox — 11/12/2026

A loja usa o quadro de Configurações do Chronicle, com os grupos Sua conta e Unidade no desktop e um seletor no celular. As permissões do menu da loja continuam definindo os destinos apresentados. Os controles de segurança, credenciamento, contratos, cobrança e integrações seguem nas rotas que já os executavam.

- Sua conta: Minha conta e segurança (`/loja/conta`) e Notificações (`/loja/notificacoes/preferencias`).
- Unidade: Dados da loja (`/loja/perfil`), Equipe (`/loja/equipe`), Conta de recebimento (`/loja/repasses/conta`), Contratos (`/loja/contratos`) e Integrações (`/loja/integracoes`).
- A Conta de recebimento aparece para o responsável habilitado a abrir a rota. A navegação de Equipe mantém o contador de revisão de acesso.
- O build de `0e1bcf3b` foi publicado em `credcompras.com`, no worktree `sandbox/chronicle-configuracoes`. As sete rotas foram conferidas com sessão real de QA em 1440 px e 390 px. A preferência de aviso foi salva, conferida após recarregar e restaurada. O convite foi aberto e fechado em ambas as larguras.

## Solicitações no sandbox — 11/12/2026

A fila segue os padrões de lista e tabela de Users e Tasks do Chronicle. O cabeçalho reúne Nova solicitação e Exportar CSV. A linha de filtros adapta-se à largura do conteúdo. As ações em lote aparecem junto à contagem quando existe seleção. Ficha, prévia, cadastro, venda e resumo usam o mesmo padrão de cabeçalhos e cartões do módulo.

O build `1a9142a4` foi publicado no sandbox. O navegador autenticado conferiu cinco larguras, a seleção em lote e o CSV. As verificações de venda e impressão usaram a prévia somente leitura. Consulte o [baseline](../SAUDE-PLATAFORMA.md#solicitações-no-sandbox--11122026).

## Revisão final no sandbox — 11/12/2026

A revisão percorreu as telas internas junto às listas de cada módulo. Incluiu confirmação da venda e resumo para impressão, atribuição de fichas, contratos e integrações, antecipações e metas, contatos da ficha do cliente, revisão de duplicados, aparelhos com IMEI e as prévias de importação de produtos. Os testes e o estado da publicação estão no [baseline da plataforma](../SAUDE-PLATAFORMA.md#revisão-de-fluxos-internos-da-loja--11122026).

## Critérios de conclusão

- As rotas CredMais existentes da loja usam o sistema visual Chronicle, sem a camada visual antiga.
- Nenhuma página de demonstração ou dado fictício do template aparece ao usuário CredMais.
- Navegação, ações, permissões, estados vazios/erro/carregamento e layout móvel continuam funcionais.
- Lint, tipos, testes, build e snapshots relevantes passam no sandbox, ou cada exceção tem causa identificada e documentada.
- A URL pública `credcompras.com` aponta para o sandbox. A ativação em produção usa o artefato validado e o digest aprovado.

## Andamento em 17/12/2026

- O branch `feat/redesign-store-dashboard` ficou obsoleto: o painel Chronicle foi publicado pelo `main` em 11/12 (`bd2699ee`), numa versão mais completa. O plano de 03/12 de simplificar o menu também foi superado pelos grupos atuais (Administração, Dia a dia, Mais ferramentas).
- As abas de cada módulo viraram navegação sublinhada, separada dos filtros em pílula dentro da página. A descrição repetida sob as abas foi retirada da loja.
- Cada cabeçalho de página mantém um único botão principal. No Início, só cobranças vencidas ficam como alerta; os demais avisos ficam no bloco "Avisos".
