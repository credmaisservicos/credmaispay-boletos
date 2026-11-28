# Matriz de papéis em homologação

O item F13-01 do plano pede evidência por papel, tela e ação. As linhas abaixo registram resultados de verificações executadas. Os papéis, critérios e cenários em aberto permanecem na [matriz de permissões e jornadas](matriz-permissoes-e-jornadas.md).

## Cadastros de crédito em 28/11/2026

O release `6eb139a184e5` foi conferido no Chromium com sessões sintéticas e segundo fator do Supabase Auth.

| Papel | Tela ou ação | Resultado observado |
| --- | --- | --- |
| Financeiro | Abrir Restrições e Pré-aprovados pelo endereço | O app redirecionou para a fila com a negativa de permissão nos dois casos. Os atalhos ficaram fora do menu. |
| Financeiro | Consultar proposta em sequência e abrir Conciliação | A proposta mostrou só os dois últimos dígitos do CPF. O histórico não ofereceu o link para a ficha completa. Conciliação abriu normalmente. |
| Análise e Administração | Abrir os dois cadastros e consultar a proposta | As páginas carregaram e a consulta mostrou o CPF da proposta sintética e o link para a ficha completa. |
| Financeiro, Análise e unidade de loja | Repetir a leitura dos quatro cadastros no PostgreSQL | A leitura direta do Financeiro foi bloqueada. A Análise conservou acesso. A loja continuou consultando a oferta da própria unidade pela função autorizada. A oferta da outra unidade ficou fora. |

O ensaio no banco foi revertido. As sessões e os vínculos do navegador foram desativados, e a proposta sintética foi removida.

## Permissões de Atendimento e anexos em 28/11/2026

Na versão `d69946e4dfa1`, as sessões de operador consultaram a caixa e abriram anexos pelo fluxo autorizado. No Financeiro, a busca por CPF pediu nome, loja ou protocolo. Análise e Administração mantiveram a busca de crédito. O PostgreSQL recusou acesso direto da sessão ao CPF dos pedidos e anexos e à chave de arquivo. Contagens, relatórios e respostas permaneceram disponíveis.

No navegador, a caixa e os contatos abriram com os três papéis e MFA. O teste de reversão abriu a caixa mascarada e o formato antigo de anexo na imagem anterior com o banco atualizado. Os pedidos, objetos e sessões sintéticos foram removidos ou desativados. [Registro](../release/registro/release-d69946e4dfa1.md)

## Atendimento legado em 28/11/2026

O release `3b56ba65c2d4` abriu o mesmo atendimento sintético no Chromium com MFA. Financeiro conferiu a máscara no cabeçalho e a ficha financeira por identificador opaco. Análise e Administração abriram a ficha completa. Os três papéis viram a conversa e conservaram os links de telefone e WhatsApp. O atendimento foi removido e as sessões de teste foram encerradas. [Registro](../release/registro/release-3b56ba65c2d4.md)

## Rede de unidades em 28/11/2026

Release `dfb8cfd10136` em homologação. O cenário usou uma matriz, uma filial e uma unidade externa sintéticas. As três contas entraram com segundo fator do Supabase Auth. O funcionário já tinha e-mail confirmado e perfil Vendedor na matriz. A concessão usou essa conta existente.

| Papel | Tela ou ação | Escopo esperado | Resultado observado |
| --- | --- | --- | --- |
| Responsável da rede | Minhas unidades, abrir matriz | Abrir a matriz na primeira aba | Balcão da matriz abriu na primeira aba. |
| Responsável da rede | Minhas unidades, abrir filial | Abrir a filial na segunda aba | Balcão da filial abriu sem trocar a unidade da primeira aba. |
| Responsável da rede | Clientes em duas abas | Cada requisição usa a unidade exibida naquela aba | O navegador registrou a sequência matriz, filial e matriz. O cabeçalho e o cadastro exibido corresponderam à unidade em cada consulta. A unidade externa ficou fora das duas. |
| Responsável da rede | Resumo da rede | Consolidar matriz e filial | O seletor, o total e o comparativo retornaram as duas unidades da rede. |
| Responsável da rede | Exportar comparativo CSV | Incluir só as duas unidades autorizadas | O CSV HTTP 200 incluiu matriz e filial. |
| Responsável da rede | Exportar CSV filtrado pela unidade externa | Recusar a exportação | HTTP 403. |
| Responsável da loja externa | Abrir Equipe e acessos da rede | Recusar a leitura da equipe | A resposta transmitida solicitou redirecionamento para Acesso negado e não incluiu a conta do funcionário da rede. |
| Responsável da rede | Conceder filial a funcionário confirmado | Registrar vínculo de Vendedor, preservando o da matriz | A ação salvou o vínculo e a trilha. Nenhum convite foi solicitado. |
| Funcionário como Vendedor na filial | Abrir Solicitações e Caixa | Permitir Solicitações e recusar Caixa | Solicitações abriu com a sessão existente. Caixa voltou ao painel com a negativa de permissão. |
| Responsável da rede | Editar perfil da filial para Caixa | Aplicar a alteração só na filial | A ação salvou e o banco registrou a alteração individual da filial. |
| Funcionário como Caixa na filial | Abrir Caixa e Solicitações | Permitir Caixa e recusar Solicitações | Caixa abriu com a mesma sessão. Solicitações voltou ao painel com a negativa de permissão. |
| Responsável da rede | Remover apenas o acesso da filial | Revogar o vínculo extra e preservar a matrícula principal | A ação removeu o vínculo da filial e o banco preservou o perfil Vendedor na matriz. |
| Funcionário após revogação | Consultar Caixa da filial na aba já aberta | Recusar a unidade revogada, sem usar a matrícula como substituto | O navegador enviou o cabeçalho explícito da filial. A resposta levou a Minhas unidades, e a filial deixou de aparecer. |
| Funcionário após revogação | Abrir Solicitações da matriz | Manter o acesso da primeira unidade | Solicitações abriu na matriz com a mesma sessão do funcionário. |

O banco confirmou um registro de auditoria para a concessão, um para a alteração e um para a remoção. Os acessos e as unidades sintéticas foram desativados. [Versão do app](../release/registro/release-dfb8cfd10136.md)

## Outros recortes já registrados

A primeira rodada autenticada cobriu Administração, Financeiro, Análise, Cobrança, Atendimento, Auditoria, responsável e funcionários da loja, vendedor e coordenador da Rua e Cliente. Os resultados e as versões estão na [rodada anterior](matriz-permissoes-e-jornadas.md#rodada-autenticada-de-28112026). A cobertura de todas as telas e ações por papel continua em execução.

