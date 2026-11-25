# Gestão de matriz, filiais e equipe

> Execute o plano por etapa e marque cada verificação concluída. Use o fluxo de execução de planos da sessão e revise os controles de acesso antes de avançar para o piloto.

**Objetivo.** A administradora da Ótica Lustosa entra uma vez, acompanha a matriz e todas as filiais confirmadas, e decide o que cada funcionário pode ver e fazer em cada unidade.

**Base técnica.** O app já tem `stores.parent_store_id` para a relação comercial, `store_branch_access` para vínculos por unidade, `/unidades/resumo` para totais e `/loja/equipe` para equipe. Hoje a edição de equipe exige administração direta da unidade e os ajustes individuais de permissões ficam restritos à primeira unidade da pessoa. A referência é [Várias unidades](../../multiple-units.md) e a regra vigente é a migration `202611210226_primary_store_team_admin.sql`.

## Como será no painel

| Módulo | O que a administradora vê e faz |
| --- | --- |
| Resumo da rede | Seleciona **Todas as unidades** ou uma loja e um período. Compara volume e valor de vendas, propostas em análise, propostas aprovadas aguardando aceite e antecipações por situação. Cada indicador abre a lista correspondente. |
| Unidades | Vê matriz e filiais identificadas pelo nome e localidade, situação de cada loja, equipe, mensalidade e pendências. Abre a unidade para operar nela. |
| Solicitações e vendas | Filtra fichas online e de balcão, vendas e pós-venda por unidade e status. Abre o registro no contexto da unidade responsável. |
| Financeiro | Acompanha caixa, antecipações, repasses e mensalidades por unidade e no total. Cada valor informa a situação e a unidade de origem. |
| Equipe e acessos | Busca pessoas de toda a rede, filtra por unidade e estado do convite, cadastra funcionários, altera permissões e remove acessos. |

O seletor terá **Todas as unidades**, **Matriz** e as filiais pelo nome. Totais e listas consolidadas são de consulta. Operações sobre uma venda, documento ou caixa exigem a unidade visível naquela aba. Cadastros e mudanças de equipe feitos no painel da rede mostram exatamente a pessoa e as unidades afetadas antes de salvar. As telas de detalhe reaproveitam os módulos da loja para clientes, estoque, pós-venda, relatórios e suporte.

## Cadastro e permissões

1. Em **Equipe → Novo funcionário**, a administradora informa nome e e-mail e escolhe uma ou mais unidades.
2. Em cada unidade, usa **Gerente**, **Vendedor** ou **Caixa** como ponto de partida e ajusta as permissões. A tela mostra o acesso efetivo antes do envio.
3. O funcionário recebe um convite para definir a própria senha. O painel mostra **Pendente**, **Ativo** ou **Desativado**, com reenvio para convites pendentes e reaproveitamento da conta quando a pessoa já faz parte da equipe.
4. A administradora pode alterar só uma unidade ou desativar a pessoa na rede. A remoção surte efeito na próxima requisição, mesmo com uma aba aberta. Desativar na rede revoga todos os vínculos dessa rede. A saída de uma filial preserva acessos autorizados em outras unidades.

| Área | Permissões a escolher por funcionário e unidade |
| --- | --- |
| Fichas, solicitações e vendas | Ver as próprias ou as da unidade, criar, complementar, enviar link de aceite, concluir venda e solicitar cancelamento. |
| Clientes e documentos | Ver cadastros e abrir documentos autorizados, editar, importar ou exportar. A leitura de uma ficha não concede acesso automático a todos os anexos ou relatórios. |
| Caixa e financeiro | Ver ou lançar no caixa, ver antecipações e repasses, ver mensalidade, pagar mensalidade e exportar relatórios financeiros. Cada ação tem permissão própria. |
| Produtos e estoque | Ver catálogo, cadastrar ou editar produtos, movimentar estoque e gerar etiquetas. |
| Agenda, pós-venda e suporte | Ver listas autorizadas, registrar ou atualizar atendimentos e abrir ou acompanhar chamados. |
| Consultas de crédito | Ver o histórico autorizado, fazer consulta paga e recarregar saldo, com as verificações atuais de finalidade. |

**Exemplo.** A mesma pessoa pode criar fichas e enviar aceite na Filial A, operar apenas o caixa na Filial B e ficar sem acesso à matriz. Outro vendedor da Filial A pode ver apenas as fichas de que é responsável. A administradora da matriz vê as duas filiais e é quem cadastra pessoas e concede acessos. Perfil de gerente não concede gestão da equipe. Decisão de crédito e autorização de repasse continuam com a CredMaisPay.

## Etapas de implementação

### 1. Confirmar a rede e autorizar a administração da matriz

- [ ] Usar `stores.parent_store_id` validado pelo operador para identificar matriz e filiais. Em staging, criar uma matriz fictícia, duas filiais, outra rede e uma loja avulsa. Antes do piloto real, confirmar a conta principal e as filiais da Lustosa pelo cadastro aprovado.
- [ ] Registrar explicitamente, em migration aditiva, a conta administradora autorizada para a matriz. Vincular a concessão a uma conta ativa com administração direta da matriz. Conceder e retirar esse poder apenas por operação autorizada e auditada da CredMaisPay. Dados como nome, e-mail ou CNPJ em comum não conferem acesso.
- [ ] Integrar a autorização a `private.active_unit()`, `private.unit_role()`, `private.administered_units()` e `public.my_units()`. Derivar acesso às filiais confirmadas no banco em cada requisição, sem criar cópias permanentes de permissões de admin. Quando a relação ou a autorização for retirada, a administração herdada termina.
- [ ] Revisar os consumidores em `src/lib/store/context.ts`, `src/app/actions/units.ts` e Storage. Preservar o escopo de uma unidade por `x-active-store`, inclusive com duas abas.
- [ ] Estender `tests/db/multiple-units.sql` e `tests/db/store-branch-signups.sql` para provar acesso à rede certa, negativa para outra rede, filial desligada e cabeçalho fora do escopo. Testar concessão, revogação e efeito sobre a leitura de documentos privados.

### 2. Centralizar cadastro, vínculos e permissões

- [ ] Adaptar `src/app/loja/equipe/page.tsx` e `src/app/actions/team.ts` para listar equipe por rede e salvar perfil e permissões para a combinação pessoa + unidade. Reutilizar os vínculos e o fluxo de convite atuais e dar ao banco a decisão de quem pode administrar cada equipe. No piloto, a administradora da matriz é o único perfil da loja que concede acesso às unidades da rede.
- [ ] Em `src/lib/store/permissions.ts` e na lógica equivalente do Postgres, ampliar o catálogo por módulo e ação. Aplicar a mesma regra a vínculos principais e extras. Manter o comportamento efetivo dos vínculos legados durante a transição e iniciar novos vínculos com os privilégios definidos no convite.
- [ ] Validar todo o conjunto de unidades antes de ativar os vínculos. Salvar perfil, permissões e concessões juntas, com auditoria de antes e depois. Tornar envio, reenvio e tentativa repetida idempotentes. Se o envio falhar, manter o estado pendente e permitir reenvio. Um vínculo pendente não dá acesso sem aceite.
- [ ] Distinguir remoção de uma unidade, remoção de toda a rede e desativação global da conta. Se a primeira unidade for removida, atualizar a unidade padrão para um vínculo válido sem copiar o perfil anterior. Uma ação da administradora restringe apenas a rede que ela administra.
- [ ] Estender `tests/db/unit-overview-team.sql`, `tests/unit-overview-team.test.mjs` e `tests/store-permissions.test.mjs` com a mesma pessoa em dois perfis, usuário de outra rede, alterações concorrentes, convite repetido, convite sem aceite e remoção com sessão aberta.

### 3. Aplicar as limitações nos módulos

- [ ] Inventariar os pontos de leitura e escrita da loja a partir de `src/lib/store/navigation.ts`. Para cada ação, ligar menu, página, Server Action, rota, RPC, política RLS e Storage à autorização correspondente. Tratar busca, notificações, atalhos, exportações e download de anexos como superfícies de acesso.
- [ ] Implementar o escopo **Próprios registros** ou **Toda a unidade** por pessoa quando a área admite autoria ou atribuição. Na fila online, quem tem acesso a toda a unidade pode encaminhar a ficha ainda sem responsável a alguém da própria unidade, se recebeu permissão para atribuir. A ficha entra no escopo individual quando é atribuída. Usar o mesmo filtro em listas, contagens, busca e relatórios. Nas áreas sem autoria ou atribuição, limitar pelo vínculo à unidade.
- [ ] Distinguir dados operacionais da loja de parecer interno de crédito, configuração bancária e autorização de repasse. Respeitar as regras atuais de financeiro e cobrança, inclusive repasses compartilhados já configurados.
- [ ] Estender `tests/db/store-selling-read-permission.sql` e criar regressões focadas por área. Validar bloqueios por URL direta, ação chamada fora da tela, exportação, arquivo privado e troca de UUID. Uma pessoa com acesso só ao caixa deve conseguir lançar quando autorizado, com anexos e propostas fora do seu escopo.

### 4. Entregar a visão de rede e ativar o piloto

- [ ] Evoluir `src/app/unidades/resumo/page.tsx` e `owner_units_summary` para totais e listas filtráveis. Consultas de rede usam a relação autorizada no banco, filtros e paginação. Somar centavos e manter situações financeiras separadas. Em `storeNavigation`, dar acesso direto a **Unidades** e **Equipe e acessos** para a administradora.
- [ ] Adicionar à cobertura do navegador em `tests/e2e/39-unidades-financeiro.mjs` o percurso da administradora e de um funcionário. Conferir filtros, duas abas, celular, falta de acesso, convite pendente e mudança de equipe.
- [ ] Validar lint, tipos, testes Node, testes SQL em banco isolado e build local. Homologar no staging com dados fictícios, incluindo o uso de versões anteriores da conta, alteração de vínculo e isolamento entre redes.
- [ ] Para o piloto, conferir a matriz, as filiais e os acessos existentes da Lustosa antes de ativar. Confirmar com a administradora a lista de acessos que terão gestão central. Aplicar a migration após backup e liberar apenas a rede confirmada. Verificar a visão consolidada, acessos por unidade e trilha de auditoria. Documentar como desativar a gestão de rede preservando os registros das lojas.

## Critérios de aceite do piloto

- A administradora entra com a conta da matriz e encontra as filiais confirmadas, compara os resultados e abre os detalhes da unidade certa.
- A equipe é cadastrada pela administradora, com uma conta por pessoa e acessos diferentes por filial.
- O funcionário vê e executa apenas as permissões concedidas. A negativa vale também para URL direta, consulta ao banco, documento e exportação.
- A retirada de acesso aparece na próxima operação e gera auditoria com pessoa, unidade, responsável pela mudança e horário.
- Clientes, propostas, vendas, contratos, saldo, mensalidades e histórico continuam associados aos mesmos IDs de loja.
