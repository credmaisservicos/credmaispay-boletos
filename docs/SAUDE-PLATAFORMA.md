# Saúde e foco da plataforma

## Referência atual

- Data: 2026-12-10
- Commit validado: `448cf367` (`main`, após ativar os domínios do sandbox)
- Produto: crediário para lojas venderem parcelado no boleto/Pix; a CredMaisPay analisa o cliente, cobra as parcelas e antecipa à loja o valor elegível.
- Stack: Next.js 16.4.6, React 19.3.0, TypeScript, pnpm 12.14.0 e Supabase auto-hospedado.

## Critério de saúde

Antes de novas features, o ciclo abaixo precisa continuar funcionando para uma loja de qualquer segmento:

1. entrar e selecionar a unidade correta;
2. cadastrar ou localizar o cliente;
3. cadastrar o produto/serviço, preço e estoque quando aplicável;
4. simular as parcelas e enviar a proposta com os documentos necessários;
5. o operador analisar e decidir humanamente;
6. a loja concluir a venda aprovada;
7. o cliente aceitar o contrato;
8. emitir, acompanhar e baixar as cobranças;
9. liberar a antecipação conforme aceite, entrada, saldo e aprovação financeira;
10. tratar cancelamento, atraso, renegociação, suporte e auditoria.

Falha de leitura, configuração ausente ou integração indisponível deve aparecer como indisponibilidade. Nunca deve virar sucesso simulado nem dado vazio apresentado como zero.

## Manter no núcleo da loja

- Início/Balcão, clientes, catálogo, estoque e nova solicitação.
- Fila e acompanhamento das propostas, venda aprovada e contrato.
- Financeiro da unidade, antecipações, cobranças em atraso, mensalidade e conta de recebimento.
- Notificações, suporte, equipe/permissões, contratos da loja e segurança.
- Importações e exportações somente quando reduzirem trabalho repetitivo do cadastro ou da operação financeira.

## Manter como apoio, sem competir com o núcleo

Simulador, fichas online, link/cartaz, agenda, orçamentos, recompra, pós-venda, relatórios, consultas de bureau, pré-aprovados, tela do balcão e módulos por segmento. Eles devem ficar acessíveis, mas fora da primeira decisão diária da loja e sempre respeitar as permissões existentes.

## Fora do caminho principal até haver demanda comprovada

Mural, avaliações, metas/ranking, materiais promocionais, funil comercial, equipe de rua, integrações de parceiros e funções experimentais. Não são para apagar: possuem rotas, testes ou dependências próprias. Devem permanecer secundários, desligados por capacidade/permissão quando necessário, sem aumentar a complexidade do atendimento.

## Regras de universalidade

- O fluxo de crédito é comum a todos os segmentos.
- O cadastro manual do operador e os convites atendem todos os segmentos do catálogo. O cadastro público permanece exclusivo para óticas; o convite de comércio variado mantém a isenção já definida.
- O segmento muda apenas catálogo, campos, limites e regras realmente necessárias.
- Nichos não devem criar cópias do fluxo de proposta, contrato, cobrança ou repasse.
- Recursos específicos, como IMEI em celulares, devem ser opcionais por produto e protegidos no banco.
- Cada unidade continua isolada por `private.current_store_id()` e RLS; a loja nunca escolhe o `store_id` de outra unidade pelo navegador.

## Evidência local do baseline

- `pnpm.cmd lint`: passou.
- `pnpm.cmd typecheck`: passou.
- `pnpm.cmd build`: passou; etapa de geração concluída em 327/327.
- `pnpm.cmd test`: executado sem falhas observáveis na rodada de 10/12/2026.
- Testes SQL no Windows: não executados por ausência de `PG_BIN`/`PG_MODULES`. A configuração do sandbox remoto abaixo resolve essa limitação sem WSL/Docker local.
- Working tree: limpo antes desta atualização documental.

## Estado operacional em 10/12/2026

- Produção ativa no commit `73a833008b8faa80eefc739bdfef8050e6c4d821`. O nicho de celulares e o controle opcional de IMEI foram publicados; a migration `202612100544_cellular_imei_reservations.sql` consta no ledger do banco. Consulte o [registro do release](release/registro/release-73a833008b8f.md).
- Saúde de produção após a ativação: container saudável; login de operador e loja HTTP 200; API responde HTTP 401 sem chave. O domínio de produção não foi alterado.
- Sandbox ativo em `https://credcompras.com` (loja), `https://admin.credcompras.com` (operador) e `https://api.credcompras.com` (Supabase); os três responderam HTTP 200 com TLS válido.
- No sandbox, Caddy atende 80/443. Next de desenvolvimento (3100), prévia pública (3200), API (54321), PostgreSQL (54322) e Mailpit (54324) escutam apenas em loopback. O UFW permite SSH, 80 e 443.
- Build da prévia gerou 327 páginas e passou no TypeScript. As migrations e o teste SQL de celulares passaram no PostgreSQL 16 descartável. O baseline Node/lint anterior segue registrado acima.

## Sandbox remoto — 10/12/2026

VPS exclusiva `srv2261658` (`179.197.233.78`), usuário `sandbox`, 2 vCPU, 8 GB RAM e 2 GB swap. O código e as ferramentas ficam em `/opt/credmais-sandbox`; os serviços são acessíveis pelo túnel SSH. Consulte [`deploy/sandbox/README.md`](../deploy/sandbox/README.md).

Nesta entrega, lint, tipos, testes Node e build passaram no Linux. Todas as 529 migrations foram aplicadas em uma instalação nova do Supabase. Os 285 arquivos SQL passaram no PostgreSQL descartável com o shim do projeto. No navegador, os painéis do operador e da loja abriram após login e MFA nativo com códigos capturados pelo hook privado de teste. A receita SSH do Orca passou no doctor com provisionamento; `destroy: none` é intencional para preservar a VPS persistente.

Na rodada adicional sobre os serviços reais do Supabase, 284 arquivos passaram inicialmente. `monthly-report-batches.sql` contou a loja demonstrativa que ainda não usava o prefixo de QA; a identificação foi corrigida no seed, e o reteste transacional desse arquivo passou. Nenhuma regra de relatório foi alterada. A distinção entre essa rodada e os 285/285 do banco descartável deve ser mantida nos relatos de validação.

A aplicação principal pode ser usada com o Codex já autenticado no Orca local, executando comandos via SSH. Executar o próprio agente na VPS requer autenticação separada naquele host. Serviços financeiros reais, bureau, envio externo de mensagens e IA paga continuam sem configuração no sandbox. Esses serviços não estão homologados por esta instalação.

## Redesign Chronicle no sandbox — 10/12/2026

- Branch `feat/redesign-store-dashboard`, commit `f07f75c9`; prévia ativa em `https://credcompras.com`, exclusivamente sandbox. Produção não foi alterada.
- A cópia de referência Chronicle v3.0.0 permanece em `/opt/credmais-sandbox/references/chronicle-v3`, com licença MIT registrada.
- Lint e typecheck passaram; o build passou e gerou 327/327 rotas. A prévia pública foi reconstruída.
- A primeira execução encontrou 14 falhas. Os fluxos quebrados foram corrigidos e as expectativas obsoletas foram alinhadas aos módulos atuais; a suíte Node passou com 1.842/1.842 testes.
- Lint e typecheck passaram na sandbox. O build compilou e gerou as 327 rotas. Nenhuma mudança foi aplicada à VPS de produção.
- Solicitações recebeu acabamento Chronicle e foi conferida no navegador Orca em desktop: filtros, estado vazio e ação principal estão visíveis.
- O navegador autenticado mostrou Início e Produtos em desktop e Produtos em 390 px. A largura do documento ficou dentro da viewport; revisão visual da migração completa ainda está pendente.
- O Chronicle já fornece a primeira camada de shell e componentes compartilhados. A migração visual das demais telas da loja ainda não terminou.
- Referências Chronicle confirmadas para Clientes (lista de usuários com painel lateral), Suporte (conversas em duas colunas) e Configurações (perfil e preferências). Nesta etapa, Clientes ganhou painel lateral com CPF/telefone mascarados; Suporte recebeu apenas o ajuste visual inicial. Configurações permanece pendente.
- A nova suíte Node passou com 1.843/1.843; lint, typecheck e build passaram (327 rotas). No navegador da sandbox, a lista de Clientes carregou após atualização completa e exibiu o estado vazio esperado da loja QA; sem registros de teste, não foi possível abrir o painel com um cliente real.
- A prévia pública foi reconstruída. `/api/ready` respondeu `{"ready":true}`. Nenhuma mudança foi aplicada à produção.

## Definition of done antes de outra feature

1. O ciclo principal tem uma prova automatizada e uma prova de navegador quando a mudança for visual.
2. O banco tem migration, RLS, permissões e teste SQL quando houver alteração de dados.
3. Lint, tipos, testes Node e build passam no mesmo commit.
4. A documentação de produto e este status refletem o comportamento real.
5. A mudança não inventa integração financeira, não cruza painéis e não amplia o primeiro nível da navegação sem necessidade diária comprovada.

Atualize este arquivo e `docs/prompts-entrega/STATUS.md` quando a fotografia de saúde, o núcleo do produto ou os bloqueios de homologação mudarem.
