# Várias unidades para o mesmo dono

Um login acessa várias unidades (lojas) do mesmo dono. Cada unidade é uma loja: dados, equipe, financeiro e mensalidade próprios. Migration `202611130186_multiple_units.sql`.

## Administração de matriz e filiais

Em **Operador → Lojas → ficha da matriz → Administração da matriz e filiais**, um administrador da CredMaisPay autoriza uma conta responsável ativa da matriz. A autorização usa as filiais aprovadas vinculadas à matriz e termina quando o vínculo ou a autorização é retirado. Os acessos diretos que a CredMaisPay já concedeu às filiais seguem o próprio vínculo.

No painel da loja, **Minhas unidades** dá acesso às unidades, aos relatórios da rede e a **Administração das lojas**. O painel da rede mostra o bairro nas lojas de mesmo nome. A administradora usa um login para consultar o consolidado e escolhe a unidade para abrir a operação local. Contratos, clientes, pagamentos e mensalidades continuam registrados na sua unidade de origem.

**Administração das lojas** (`/unidades/equipe`) é a entrada da administradora da rede depois do login. Tem um seletor de loja no topo, um cartão com os números de cada loja em Todas as lojas e, com uma loja escolhida, as abas **Resumo** (vendas, análise, pendências com a ação de cada uma), **Funcionários** (só os dela) e **Atividades** (quem fez o quê, por `network_activity`, migration `202612080538`, sem detalhes nem abertura de documentos). Na conta de cada pessoa a administradora pode:

- **Inativar e Reativar** (`set_network_staff_active`): bloqueia a conta inteira na hora, encerra as sessões e mantém função e permissões. Ela só desfaz o próprio bloqueio (`network_blocked_at`); um bloqueio feito pela CredMaisPay ou pela unidade continua valendo.
- **Enviar link de nova senha** (`claim_network_password_reset`): funcionários e responsáveis das filiais, no máximo um por minuto. O link vai só para o e-mail da pessoa, e a verificação em duas etapas dela não muda. Filial não tem senha própria.
- **Encerrar sessões** (`end_network_staff_sessions`).

Quem também trabalha fora da rede não pode ser inativado nem desconectado por aqui: a administradora remove o acesso às unidades dela. Todas exigem segundo fator recente e ficam na auditoria. Migration `202612080537_network_staff_admin.sql`, teste `tests/db/network-staff-admin.sql`.

Nesse painel a administradora cadastra a pessoa pelo e-mail e define perfil e permissões em cada unidade. Convidados novos ficam pendentes até confirmar o convite. Retirar o acesso de uma filial preserva os demais vínculos. Ao retirar a pessoa da rede, acessos concedidos por outra rede são preservados. Cada mudança de acesso tem registro de auditoria.

Em **Administração das lojas → Responsáveis**, a administração da Matriz pode autorizar um responsável ativo a editar capacidades operacionais dos funcionários da própria filial. Em **Equipe → Capacidades desta filial**, ele pode ajustar a atribuição de fichas, a consulta ao catálogo, estoque e pós-venda, a agenda e o suporte. Perfis, convites, contas e permissões financeiras, comerciais e contratuais seguem pela administração central. A autorização vale enquanto o responsável mantém o vínculo ativo e a administração que concedeu continua autorizada. Migration `202611260415_delegate_branch_team.sql`.

As migrations `202611250274` a `202611250279` entregam autorização da rede, permissões por ação, equipe e relatórios. A liberação inicial é por matriz. Para interromper a gestão central, use **Desativar gestão da rede** na ficha da matriz. A opção revoga a administração herdada e preserva os vínculos de funcionários e os registros da operação.

## Modelo

- **Primeira unidade**: continua em `user_memberships.store_id`. Nada é migrado: ids de lojas, vendas, clientes, contratos e histórico não mudam.
- **Unidades extras**: vínculos em `store_branch_access` (papel, perfil e permissões **por unidade**). O dono ganha o vínculo (`store_admin`) quando o operador aprova a unidade.
- **Unidade ativa = parâmetro da requisição**, nunca estado da conta. O servidor manda `x-active-store` ao banco quando a requisição identifica a unidade e o banco confere (`private.active_unit`): conta ativa, MFA, unidade ativa e vínculo. Sem cabeçalho vale a primeira unidade. Cabeçalho inválido ou com unidade sem acesso devolve **nenhuma** unidade.
- `private.current_store_id()`, `is_store_admin()` e `store_can()` leem a unidade ativa; por isso RLS, RPCs e Server Actions existentes passam a valer para a unidade da requisição sem mudar uma a uma. O papel e as permissões são os que o usuário tem **naquela** unidade.
- **Storage**: a unidade é a primeira pasta do caminho. As políticas usam `private.unit_role(pasta)` e, para documentos de proposta, `private.unit_application_open` (proposta aberta naquela unidade, sem depender da RLS da requisição), não o cabeçalho. As sessões de upload pelo celular também seguem a unidade da linha. O cliente do navegador não envia o cabeçalho (outra origem; evita preflight CORS).
- `switch_store` e `my_branches` foram removidos: a troca persistente fazia da unidade um estado global da conta, compartilhado por todas as abas.

## Aba, cookie e servidor

- `/unidades` (fora do layout da loja) lista as unidades e leva a `selectUnit`, que o banco confirma antes de gravar o cookie `cm_unit` (sessão, legível, só indica o padrão de uma carga nova; apagado ao sair).
- Várias unidades sem escolha (nova sessão, ou a escolhida perdeu o acesso) → `/unidades`. Conta de uma unidade nunca vê essa tela.
- `UnitGuard` (só contas com várias unidades): toda requisição da página para a própria origem leva `x-active-store` da unidade **renderizada naquela aba**; a aba com foco mantém o cookie na sua unidade; página carregada com a unidade de outra aba volta à unidade da aba antes de operar. Essa página fica bloqueada (diálogo modal) até a unidade renderizada ser a da aba; se a volta demora mais de cinco segundos ou falha, o bloqueio continua e oferece "Tentar novamente" ou "Escolher unidade" (nunca adota a unidade da outra aba). Trocar de unidade com uma solicitação preenchida pede confirmação antes de mudar a unidade da aba (`data-unit-switch`). Resultado: formulário pendente na aba A continua na unidade A mesmo depois de trocar para B na aba B; voltar do navegador usa a unidade da página mostrada.
- Seletor no topo (nome da unidade sempre visível) e atalho para `/unidades`.

## Nova unidade e cobrança

1. O responsável (`store_admin`) **da unidade em que está** abre **Minhas unidades > Adicionar unidade** (quem é responsável só em outra unidade vê a orientação de entrar nela antes; sem unidade escolhida, escolher primeiro). A tela mostra mensalidade, taxa de adesão e quando a cobrança começa (valores de `platform_settings`, mesma regra de qualquer loja nova); se a configuração não carregar, não mostra prazo nem preço e não abre o formulário. O formulário sugere **só** nome e CPF do responsável, lidos da unidade em que o responsável já está, com aviso para conferir; o e-mail é o da conta e nada de endereço, CNPJ, telefone, conta de recebimento ou termos é copiado. Valor digitado, rascunho restaurado ou resposta do servidor vencem a sugestão; falha ao ler os dados avisa e deixa preencher à mão.
2. `submit_unit_signup` grava um pedido na fila de cadastros (`origin = 'unit'`, `owner_user_id`). O e-mail do responsável é sempre o login do dono; nenhum login novo. Documento já enviado para pedido pendente de outro dono é recusado. Reenvio idêntico não duplica. Máximo de 10 pedidos pendentes por dono.
3. O operador aprova em `/operador/lojas/cadastros`. Só então a loja existe (`approve_store_signup` cria a loja, aplica o cadastro e vincula o dono; sem convite).
4. **Cobrança**: `generate_monthly_fees` continua sendo o único gerador, idempotente por loja ativa, a partir do `billing_start_on` da própria loja. Pedido pendente não cobra. Unidade aprovada segue a regra vigente (período e taxa de adesão como qualquer loja). Loja existente não é tocada: a migration não insere cobrança nem altera loja.
5. Bloqueio por taxa de adesão em atraso continua por unidade (`store_is_blocked(store_id)`): uma unidade bloqueada não bloqueia as outras e o dono ainda troca de unidade, vê mensalidades e fala com o suporte.
6. Mesmo CNPJ/CPF: permitido só quando todas as lojas com aquele documento são administradas pelo mesmo dono (`owner_has_unit`). Documento de terceiro continua recusado.

O responsável autorizado pela CredMaisPay para administrar uma rede pode entrar na Matriz e escolher **Solicitar filial com Pix da Matriz**. O formulário mostra o final da chave Pix ativa na revisão. O pedido guarda o vínculo com a Matriz e usa o mesmo login, com dados da filial preenchidos separadamente. A aprovação confere de novo a autorização e a conta de recebimento e vincula a filial ao Pix vigente da Matriz. Se houver recusa, o responsável pode enviar outro pedido pelo painel da Matriz. **Adicionar unidade** mantém o cadastro independente. Migration `202611260412_matrix_branch_requests.sql`.

## Equipe por unidade fora de redes com gestão central

O responsável de uma unidade (e só da unidade da requisição) gerencia quem trabalha nela:

- `unit_team_candidates(unidade)`: funcionários ativos das **outras unidades que ele administra** e que ainda não têm acesso aqui. Não há busca por e-mail nem lista de terceiros.
- `grant_unit_staff_access(pessoa, unidade, perfil)`: cria o vínculo `store_staff` com perfil gerente/vendedor/caixa (nunca responsável nem operador, nunca o próprio ator). Resposta `ok`, `already` (repetição não duplica nem muda o perfil) ou `inactive`; alvo fora do que ele administra é `not_eligible`.
- `set_unit_staff_profile(pessoa, unidade, perfil)`: muda o perfil só naquela unidade.
- `revoke_unit_staff_access(pessoa, unidade)`: `ok`, `already`, `not_staff` (responsável não é removido por aqui) ou `only_unit` (a unidade é a única da pessoa: use Desativar). Vínculo extra: apaga só ele. Primeira unidade da pessoa: na mesma transação, a primeira unidade passa para o vínculo mais antigo, com o papel/perfil/permissões que a pessoa já tinha nele; as outras unidades seguem como estavam. `user_memberships.active` (global da conta) nunca é alterado.
- `unit_staff_scope(unidade)`: quantas **outras** unidades cada pessoa tem, só para a tela oferecer "Remover desta unidade" quando não tira o único acesso e avisar que Desativar bloqueia a conta inteira.
- Cada chamada revalida no banco: responsável da unidade pedida **e** unidade da requisição (`private.assert_unit_admin`), MFA, trava da linha de `user_memberships` da pessoa (`for update`) contra concorrência. Auditoria: trigger existente (`store.unit_access_*`) mais `store.unit_staff_granted|profile|revoked`.
- Permissões individuais (quadro de permissões) continuam só para a primeira unidade da pessoa; quem chega por vínculo segue o perfil da unidade.
- Quem administra a unidade só por vínculo consulta a equipe; dar acesso, mudar perfil e remover exigem o responsável direto (`private.assert_primary_unit_admin`), e a tela só mostra esses controles para ele. A lista de e-mails da equipe e a transferência de solicitação incluem as pessoas vinculadas à unidade.

## Resumo consolidado (`/unidades/resumo`)

`owner_units_summary(de, ate, unidade)` devolve uma linha por unidade administrada pela conta (primeira unidade em `user_memberships` e vínculos `store_admin`; MFA e loja ativa), agregando no banco com subconsultas separadas por loja (sem join entre vendas, propostas e antecipações, soma em centavos `bigint`). Dias em America/Sao_Paulo, `[de 00:00, ate+1 00:00)`, máximo de cinco anos; padrão é o mês até hoje. Vendas por data da venda (canceladas contadas à parte e fora do valor); propostas aguardando análise (`submitted`/`in_review`) e antecipações a receber (`awaiting_approval`/`pending`/`processing`) são a situação de agora; antecipações concluídas por data de conclusão; em revisão (`failed`) só aparece quando existe. Sem unidade administrada, o banco recusa (`42501`) e a tela explica; erro de consulta nunca vira zero. Nenhuma política de tabela foi ampliada.

A administração autorizada da matriz usa o **Resumo da rede** para comparar vendas no crediário, vendas no balcão, decisões finais de crédito, antecipações creditadas e vendas ativas com parcelas vencidas do período. O CSV usa os mesmos filtros e valores do comparativo. O OFX traz antecipações e repasses creditados no período, com saldo equivalente à soma desses créditos. Cada download é registrado antes de sair do banco. Migration `202611260410_store_network_comparison_export.sql`.

## Pix conjunto das mensalidades

Em **Financeiro da rede → Mensalidades e adesão**, a administração autorizada da matriz pode reservar de 2 a 50 mensalidades elegíveis da rede e gerar um único Pix. A emissão e o encerramento exigem segundo fator recente. A cobrança usa o titular cadastrado da matriz.

A reserva bloqueia a emissão individual das mensalidades selecionadas. O aviso de pagamento do Asaas só dá baixa se o valor corresponder ao total e cada mensalidade ainda estiver vinculada à reserva. Divergências vão para Conciliação. Se o Pix expirar, a matriz pode encerrar a cobrança depois da confirmação do Asaas. Uma emissão que ainda aguarda confirmação mantém a reserva até a conferência do provedor.

O recurso inicia desabilitado em Configurações → Funções em teste, com a chave network_fee_pix. No piloto, selecione a matriz. Desativar o piloto impede novas reservas e deixa a consulta e o encerramento das cobranças existentes disponíveis. A aprovação do piloto depende da homologação da emissão, da confirmação e do encerramento no Asaas. Migration 202611280484.

## Ferramentas do dia a dia da rede

A administração autorizada da matriz tem, em **Minhas unidades**:

- **Pendências**: o que está parado em cada unidade hoje. Inclui parcelas atrasadas e vencendo, pedido de informação da análise, aprovação perto de vencer, entrada não paga, contrato sem aceite, entrega não registrada, resposta do suporte e fichas sem atendimento. Cada item abre na unidade certa. É só leitura (`store_network_pending`, migration `202611280512`).
- **Estoque da rede**: saldo de cada produto por unidade, pelo vínculo do catálogo da rede. Ao enviar, as peças saem da origem na hora e ficam em trânsito. A unidade de destino confirma em **Produtos › Estoque**. O cancelamento devolve as peças, e cada passo gera movimentação e auditoria (`stock_transfers`, migration `202611280513`).
- **Recados**: aviso interno para as unidades escolhidas, com confirmação de leitura por unidade. O recado aparece em **Comunicados** no painel da unidade (`network_notices`, migration `202611280514`).
- **Metas**: meta mensal de vendas no crediário por unidade, a mesma meta da unidade que a loja vê, e o andamento do mês (`network_goals`, migration `202611280516`).
- **Padrões**: compara e aplica a várias unidades as configurações que a loja controla: o que os funcionários veem e o alerta de saldo baixo das consultas (`apply_network_store_defaults`, migration `202611280515`).

- **Visão geral**: entrada de **Matriz e filiais** com vendas do mês, solicitações em análise, pendências de hoje e antecipação a receber da rede e de cada unidade (`owner_units_summary` e `store_network_pending`).
- **Dados das filiais**: telefone, e-mail e WhatsApp da ficha online de cada unidade, editados num lugar só e auditados na filial (`network_unit_contacts`, `update_network_unit_contacts`, migration `202611300534`). Razão social, documento e endereço continuam no cadastro conferido pela CredMaisPay.

O alcance é sempre o de `private.network_units()`. Unidade fora da rede é recusada no banco.

## Catálogo da rede

Em **Minhas unidades → Catálogo**, a administração da Matriz seleciona produtos ativos e publica em uma filial ativa da rede. A filial recebe uma cópia vinculada com suas variações e estoque inicial zero. Custo, fotos, estoque e histórico são próprios de cada unidade. A Matriz escolhe se a filial pode ajustar o preço, a entrada e o preço das variações. Uma nova publicação usa a cópia que já existe, preserva seu estoque e atualiza essa permissão. Quando somente a Matriz pode ajustar o preço, a publicação aplica os valores atuais da Matriz novamente. Se um SKU já estiver em uso na filial, a seleção inteira volta para conferência. Migration `202611260413_store_network_catalog.sql`.

Em **Produtos → Ajustar preços em lote**, a equipe autorizada escolhe produtos da unidade e confere o preço base calculado antes de aplicar o percentual. O banco confirma os preços mostrados, a autorização de cada item e o valor mínimo acima da entrada. O ajuste é aplicado por inteiro e os preços anteriores e novos ficam na auditoria. Migration `202611260417_bulk_store_product_prices.sql`.

## Transferência de cadastro entre filiais

A administração da Matriz entra na filial de origem e abre **Clientes → Ficha do cliente → Transferir cadastro para outra filial**. O cliente entra na própria conta no App do Cliente e responde em **Segurança e privacidade → Transferências entre filiais**. Ele pode retirar a autorização até a loja concluir o pedido. A conclusão cria no destino um cadastro com nome, CPF, telefone e e-mail, e arquiva a ficha da origem. Compras, contratos, documentos, referências e histórico permanecem na origem. Se o CPF já estiver cadastrado no destino, o pedido fica disponível para revisão sem alterar os cadastros. Migration `202611260414_network_customer_transfer.sql`.

Na ficha do cliente, **Pedir revisão de duplicados** abre um chamado após a loja selecionar outro cadastro da mesma unidade e informar o motivo. A equipe de análise pode comparar as duas fichas a partir do chamado e responder à unidade. Se o mesmo par já tiver um chamado, o painel abre a conversa existente. O pedido preserva os cadastros, vínculos e históricos. Migration `202611260416_customer_duplicate_review_requests.sql`.

## Auditoria

Todo vínculo criado, alterado ou removido gera `audit_events` (`store.unit_access_insert|update|delete`), por trigger. Pedido: `store.unit_requested`; aprovação: `store.created` com `unit_of_owner`.

## Notificações

Notificações de uma unidade também são copiadas, uma vez, para quem tem vínculo com ela (trigger por comando em `user_notifications`). Push e e-mail de cobrança por unidade seguem as regras atuais por loja. O aviso de bloqueio pela taxa de adesão e o lembrete de pré-aprovação vencendo chegam também a quem só tem vínculo com a unidade (`private.unit_people`). Migration `202611280511_review_followups.sql`.

O painel da unidade também recebe um sinal ao criar, alterar ou remover uma proposta. Cada aba se inscreve na unidade que o servidor confirmou. O banco verifica o vínculo ativo, a capacidade de ler propostas e o alcance do perfil. O sinal só pede uma nova leitura pelos caminhos normais do painel. Em caso de desconexão, use **Notificações → Atualizar painel**. Migration `202611260411_store_application_refresh.sql`.

## Limites conhecidos

- Equipe: funcionário novo é criado dentro da unidade ativa. Vincular um funcionário que já é da equipe de outra unidade do mesmo responsável é feito pelo responsável em `/loja/equipe` (seção abaixo); `grant_branch_access` continua sendo do operador. Responsáveis (`store_admin`) que chegam por vínculo continuam em leitura: alterações são da CredMaisPay.
- "Responsável" = quem administra a loja (`store_admin`): quem recebe esse papel de um operador também pode pedir unidades (decisão de produto a confirmar se só o dono deve poder).
- Unidade que perde o acesso (vínculo removido ou desativada): a aba recebe nenhuma unidade e vai para `/unidades`; nada cai na primeira unidade. Devolver para correção não existe para pedido de unidade (o dono reenvia); reanálise mantém a origem.
- O pedido de unidade não anexa cartão CNPJ novo; o operador confere o documento (o dono já foi analisado).
- Operação financeira real (Asaas) não foi exercitada por esta entrega.

## Rollback

A imagem anterior funciona com o esquema novo (colunas, tabelas e funções são aditivas). Para voltar a migration em si, em transação, no banco do `crediario` com o papel dono de cada objeto e depois de `pg_dumpall`:

1. Restaurar `private.current_store_id`, `private.is_store_admin` (`202611010019_mfa_enforcement.sql`) e `private.store_can` (`202611120176_staff_permissions.sql`).
2. Restaurar as políticas de storage de `application_documents`, `store_logos`, `counter_signatures` e `product_photos` (`202610310001`, `202610310002`, `202610310015`, `202611010016`, `202611010050`, `202611040067`).
3. Recriar `switch_store`/`my_branches` (`202611120176`/`202611010051`), `private.apply_store_registration(uuid, jsonb)` (`202611030061`) e `approve_store_signup` (`202611040100`).
4. `drop` das funções `my_units`, `my_unit_requests`, `current_unit`, `submit_unit_signup`, `private.active_unit`, `unit_role`, `requested_store_id`, `is_unit_owner`, `owner_has_unit`; dos triggers `store_branch_access_audit` e `user_notifications_unit_links`; da coluna `store_signup_requests.owner_user_id` (antes, recusar ou concluir pedidos `unit`).

5. Migration `202611130189` (aditiva, sem dados): `drop` das funções `public.owner_units_summary`, `unit_team_candidates`, `unit_staff_scope`, `grant_unit_staff_access`, `set_unit_staff_profile`, `revoke_unit_staff_access` e `private.administered_units`, `assert_unit_admin`, `unit_staff_role`, e dos índices `sales_store_created_idx` e `store_payouts_store_completed_idx`. Vínculos criados por elas são linhas comuns de `store_branch_access` e continuam válidos (o operador os remove com `revoke_branch_access`).

Unidades já aprovadas continuam existindo como lojas comuns (com cobrança própria) mesmo sem os vínculos.

## Verificação

`tests/multiple-units.test.mjs` e `tests/unit-overview-team.test.mjs` (Node), `tests/db/multiple-units.sql` e `tests/db/unit-overview-team.sql`, `tests/e2e/39-unidades-financeiro.mjs` (navegador, demonstração) (isolamento, abas, papéis por unidade, pedido, aprovação, idempotência da cobrança, bloqueio isolado e notificações). Relatório da entrega: `docs/reviews/2026-11-13-multiplas-unidades.md`.
