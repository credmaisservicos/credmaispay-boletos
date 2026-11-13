# Várias unidades para o mesmo dono

Um login acessa várias unidades (lojas) do mesmo dono. Cada unidade é uma loja: dados, equipe, financeiro e mensalidade próprios. Migration `202611130186_multiple_units.sql`.

## Modelo

- **Primeira unidade**: continua em `user_memberships.store_id`. Nada é migrado: ids de lojas, vendas, clientes, contratos e histórico não mudam.
- **Unidades extras**: vínculos em `store_branch_access` (papel, perfil e permissões **por unidade**). O dono ganha o vínculo (`store_admin`) quando o operador aprova a unidade.
- **Unidade ativa = parâmetro da requisição**, nunca estado da conta. O servidor manda `x-active-store` em toda chamada ao banco e o banco confere (`private.active_unit`): conta ativa, MFA, unidade ativa e vínculo. Sem cabeçalho vale a primeira unidade (conta de uma unidade e clientes antigos não mudam). Cabeçalho com unidade sem acesso devolve **nenhuma** unidade, nunca outra.
- `private.current_store_id()`, `is_store_admin()` e `store_can()` leem a unidade ativa; por isso RLS, RPCs e Server Actions existentes passam a valer para a unidade da requisição sem mudar uma a uma. O papel e as permissões são os que o usuário tem **naquela** unidade.
- **Storage**: a unidade é a primeira pasta do caminho. As políticas usam `private.unit_role(pasta)` e, para documentos de proposta, `private.unit_application_open` (proposta aberta naquela unidade, sem depender da RLS da requisição), não o cabeçalho. As sessões de upload pelo celular também seguem a unidade da linha. O cliente do navegador não envia o cabeçalho (outra origem; evita preflight CORS).
- `switch_store` e `my_branches` foram removidos: a troca persistente fazia da unidade um estado global da conta, compartilhado por todas as abas.

## Aba, cookie e servidor

- `/unidades` (fora do layout da loja) lista as unidades e leva a `selectUnit`, que o banco confirma antes de gravar o cookie `cm_unit` (sessão, legível, só indica o padrão de uma carga nova; apagado ao sair).
- Várias unidades sem escolha (nova sessão, ou a escolhida perdeu o acesso) → `/unidades`. Conta de uma unidade nunca vê essa tela.
- `UnitGuard` (só contas com várias unidades): toda requisição da página para a própria origem leva `x-active-store` da unidade **renderizada naquela aba**; a aba com foco mantém o cookie na sua unidade; página carregada com a unidade de outra aba volta à unidade da aba antes de operar. Essa página fica bloqueada (diálogo modal) até a unidade renderizada ser a da aba; se a volta demora mais de cinco segundos ou falha, o bloqueio continua e oferece "Tentar novamente" ou "Escolher unidade" (nunca adota a unidade da outra aba). Trocar de unidade com uma solicitação preenchida pede confirmação antes de mudar a unidade da aba (`data-unit-switch`). Resultado: formulário pendente na aba A continua na unidade A mesmo depois de trocar para B na aba B; voltar do navegador usa a unidade da página mostrada.
- Seletor no topo (nome da unidade sempre visível) e atalho para `/unidades`.

## Nova unidade e cobrança

1. O responsável (`store_admin`) **da unidade em que está** abre **Minhas unidades > Adicionar unidade** (quem é responsável só em outra unidade vê a orientação de entrar nela antes; sem unidade escolhida, escolher primeiro). A tela mostra mensalidade, taxa de adesão e quando a cobrança começa (valores de `platform_settings`, mesma regra de qualquer loja nova); se a configuração não carregar, não mostra prazo nem preço e não abre o formulário.
2. `submit_unit_signup` grava um pedido na fila de cadastros (`origin = 'unit'`, `owner_user_id`). O e-mail do responsável é sempre o login do dono; nenhum login novo. Documento já enviado para pedido pendente de outro dono é recusado. Reenvio idêntico não duplica. Máximo de 10 pedidos pendentes por dono.
3. O operador aprova em `/operador/lojas/cadastros`. Só então a loja existe (`approve_store_signup` cria a loja, aplica o cadastro e vincula o dono; sem convite).
4. **Cobrança**: `generate_monthly_fees` continua sendo o único gerador, idempotente por loja ativa, a partir do `billing_start_on` da própria loja. Pedido pendente não cobra. Unidade aprovada segue a regra vigente (período e taxa de adesão como qualquer loja). Loja existente não é tocada: a migration não insere cobrança nem altera loja.
5. Bloqueio por taxa de adesão em atraso continua por unidade (`store_is_blocked(store_id)`): uma unidade bloqueada não bloqueia as outras e o dono ainda troca de unidade, vê mensalidades e fala com o suporte.
6. Mesmo CNPJ/CPF: permitido só quando todas as lojas com aquele documento são administradas pelo mesmo dono (`owner_has_unit`). Documento de terceiro continua recusado.

## Auditoria

Todo vínculo criado, alterado ou removido gera `audit_events` (`store.unit_access_insert|update|delete`), por trigger. Pedido: `store.unit_requested`; aprovação: `store.created` com `unit_of_owner`.

## Notificações

Notificações de uma unidade também são copiadas, uma vez, para quem tem vínculo com ela (trigger por comando em `user_notifications`). Push e e-mail de cobrança por unidade seguem as regras atuais por loja.

## Limites conhecidos

- Equipe: funcionário novo é criado dentro da unidade ativa. Vincular um funcionário existente a mais de uma unidade continua sendo ação do operador (`grant_branch_access`). A lista de equipe mostra também quem chega pela unidade extra (`unit_linked_access`, migration `202611130188`), em leitura: nome, papel e último acesso, sem controles; alterações são da CredMaisPay.
- Atualização em tempo real do navegador usa a conta sem cabeçalho de unidade: eventos de unidades extras podem chegar só no próximo refresh.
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

Unidades já aprovadas continuam existindo como lojas comuns (com cobrança própria) mesmo sem os vínculos.

## Verificação

`tests/multiple-units.test.mjs` (Node) e `tests/db/multiple-units.sql` (isolamento, abas, papéis por unidade, pedido, aprovação, idempotência da cobrança, bloqueio isolado e notificações). Relatório da entrega: `docs/reviews/2026-11-13-multiplas-unidades.md`.
