# Revisão independente da auditoria de produto, UX, arquitetura e segurança

Data: 2026-11-25  
Branch: `feat/branch-store-commerce-onboarding`  
HEAD: `b1bd14fd2864158e19ef9f92c81e31a35bc6bc04`

## Veredito executivo

O produto não precisa de reconstrução. Há uma base funcional consistente: painéis separados, navegação por papel, fluxo principal de proposta → análise → venda → contrato → pagamento, controles de MFA, RLS, idempotência financeira, estados vazios e vários testes de regressão.

O produto ainda não está pronto para ser declarado “SaaS profissional validado” ou liberado sem uma etapa de homologação. A maior razão não é uma falha única de UI: é a combinação de worktree não reproduzível, 52 entradas de migrations em estado local, ausência de execução real de Postgres/Storage, navegador e integrações, além de carga excessiva em algumas consultas de listas.

As 13 recomendações da auditoria anterior continuam tecnicamente pertinentes como controles, mas 12 têm implementação posterior visível no código atual. Nenhuma dessas implementações prova que a migration esteja aplicada no banco de produção. A recomendação de documentação foi parcialmente atendida. A proposta de renomear “A vencer” para “Em aberto” deve ser rejeitada.

Conclusão: **bloquear a declaração de prontidão de produção até fechar a proveniência do release, executar SQL/RLS isolado e fazer QA de navegador**. Depois disso, priorizar a simplificação de navegação e a correção dos achados de acessibilidade/performance.

## Escopo, método e limites

`docs/audit/` não existia. Foram lidos integralmente os relatórios equivalentes em `docs/auditoria/2026-11-15-271af39d9bf0b46455bfacdfb5aa9d91730c1a54/`, incluindo Markdown, CSV, JSON, evidências e checklist. Eles descrevem a Etapa A feita em árvore limpa no commit `271af39d9bf0b46455bfacdfb5aa9d91730c1a54`.

Também foram confrontados, no estado atual do worktree:

- `PRODUCT.md`, `AGENTS.md`, `docs/multiple-units.md`, documentação de operação e planos de navegação;
- layouts, navegação, páginas e componentes de loja, operador, cliente e equipe de rua;
- actions, APIs, integrações Asaas, autenticação, contexto de unidade e migrations críticas;
- testes unitários, de contrato, E2E e SQL por inspeção;
- `graphify-out/graph.json` existente, apenas como mapa de orientação. Ele foi gerado anteriormente e não foi reconstruído nesta revisão;
- verificações locais seguras, sem Docker, WSL, dados reais, banco externo ou produção.

O worktree não é um baseline limpo: `git status --porcelain` retornou **445 entradas**, incluindo **52 migrations** e **132 arquivos de teste** em estado modificado ou não rastreado. Essas alterações pertencem ao usuário e foram preservadas.

### Evidências executadas

| Verificação | Resultado | O que prova | O que não prova |
|---|---|---|---|
| `pnpm.cmd lint` | PASS | ESLint terminou com `LINT_EXIT=0` | comportamento funcional ou visual |
| `pnpm.cmd typecheck` | PASS | tipos e route types gerados | migrations aplicadas ou runtime |
| testes selecionados com `--experimental-test-isolation=none` | **93 pass, 0 fail** | contratos locais, mocks e regressões textuais | Postgres, RLS, Storage, navegador e Asaas real |
| `pnpm.cmd test` | **138/138 falharam antes das asserções** com `spawn EPERM` | bloqueio do runner no Windows | falha do produto |
| `pnpm.cmd build` | FAIL ao baixar Manrope de `fonts.googleapis.com` | o build não é reproduzível offline neste ambiente | erro de TypeScript ou lógica de aplicação |
| navegador/dev server | não executado nesta revisão | — | teclado, foco, contraste, responsividade, hosts e fluxos reais |
| SQL/RLS/Storage | não executado | — | isolamento, policies e estado instalado do banco |

As regras de interface consultadas foram as [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md). A análise visual abaixo é estática; não substitui inspeção renderizada.

## Mapa atual do produto

### Perfis e limites

| Perfil | Área | Evidência | Limite funcional esperado |
|---|---|---|---|
| Operador administrador | `/operador` | `src/lib/auth/access.ts:8-17`, `src/lib/operator/permissions.ts` | plataforma, equipe, configuração e funções administrativas |
| Operador analista | `/operador` | `src/components/app-shell.tsx:149-153` | análise de crédito e consultas conforme capability |
| Operador financeiro | `/operador` | `src/components/app-shell.tsx:158-161` | conciliação, cobrança e repasses conforme capability |
| Responsável da loja | `/loja` | `src/lib/store/navigation.ts:23-28` | unidade, vendas, clientes, financeiro e equipe autorizados |
| Funcionário da loja | `/loja` | `src/lib/auth/access.ts:14-17` | capacidades e perfil da unidade, não apenas menu |
| Cliente final | `/cliente` e links públicos | `src/app/cliente/(app)/layout.tsx:29-68` | próprias compras, contratos, pagamentos e atendimento |
| Equipe de rua | `/rua` | `src/app/rua/field-nav.tsx:7-23` | fichas, agenda, contatos, metas e comissões |

As permissões são verificadas no servidor em páginas/actions/RPCs relevantes. A ocultação do menu não é suficiente e não deve ser usada como prova de autorização.

### Navegação observada

| Área | Estrutura atual | Avaliação independente |
|---|---|---|
| Loja | 5 grupos: Atendimento, Clientes, Operação da loja, Financeiro, Minha loja; mobile com Início, Solicitações, Clientes e Mais. `src/lib/store/navigation.ts:29-92`, `src/components/app-shell.tsx:202-275` | boa cobertura, mas mistura tarefas de balcão, marketing, treinamento e administração |
| Operador | 8 grupos: Hoje, Análise de crédito, Cobrança, Financeiro, Lojas e vendas, Captação, Resultados, Sistema. `src/components/app-shell.tsx:145-180` | amplo demais para aprendizado inicial; “Relatórios” reúne destinos heterogêneos |
| Cliente | 4 itens: Início, Pagamentos, Compras, Conta. `src/app/cliente/(app)/customer-nav.tsx:8-22` | Conta concentra pelo menos 11 destinos relacionados; suporte e documentos importantes ficam escondidos |
| Rua | Início, Agenda, Contatos, Metas e Comissões. `src/app/rua/field-nav.tsx:7-23` | a estrutura é coerente com o uso móvel e não precisa de reescrita ampla |

### Jornadas principais

1. Loja: abrir solicitação → cadastrar cliente/proposta/documentos → aguardar decisão → concluir venda → acompanhar contrato/entrada/repasse. Ações e estados estão em `src/components/application-form.tsx`, `src/lib/workflow/store-sale.ts` e `src/app/loja/solicitacoes/[id]/venda/page.tsx`.
2. Operador: caixa/fila → assumir análise → revisar documentos/capacidade → decidir → cobrar/conferir → repassar. A fila usa paginação de 40 em `src/app/operador/fila/page.tsx`.
3. Cliente: início prioriza contrato pendente ou pagamento → compra → parcelas/recibos → atendimento/pós-venda. Evidência: `src/app/cliente/(app)/inicio/page.tsx:60-149`.
4. Rua: escolher loja → dados do cliente → compra → revisão/consentimento → protocolo. Evidência: `src/app/rua/nova/field-form.tsx:103-166`.

## Confronto com a auditoria anterior

Classificação: **Aprovada** = a recomendação continua correta e há evidência suficiente de implementação no código; **Aprovada com ressalvas** = há implementação estática, mas falta prova de banco/runtime/produto; **Rejeitada** = a recomendação não deve ser aplicada; **Necessita investigação adicional** = não é seguro decidir sem execução ou decisão de produto.

| ID anterior | Situação no estado atual | Decisão | Evidência atual e ressalva |
|---|---|---|---|
| A-01 Storage por unidade | remediação com helper `security definer`; policy posterior acrescenta `unit_can` | Aprovada com ressalvas | `202611150193_audit_remediations.sql:3-37`, `202611220237_document_storage_vender_capability.sql:1-24`; a migration 237 está não rastreada e RLS real não foi executado |
| A-02 escrita direta em `customers` | policies passaram a exigir `store_can`, mas `INSERT` e `UPDATE` não expressam a mesma regra | Aprovada com ressalvas | `202611150193_audit_remediations.sql:39-56`, `202611220253_store_selling_data_capability.sql:13-18`; falta decidir se `clientes` sozinho pode criar e testar PostgREST com funcionários sem cada capability |
| A-03 ressubmissão de proposta | wrapper público exige capability, unidade e visibilidade | Aprovada com ressalvas | `202611160206_submit_application_guards.sql:7-26`; a lógica atual parece correta, mas só teste SQL com duas identidades prova o caso |
| A-04 chargeback sem revisão | webhook chama `flag_payment_review` para eventos financeiros não liquidados; há teste local | Aprovada com ressalvas | `src/app/api/webhooks/asaas/route.ts:75-81`, `tests/asaas-webhook.test.mjs`; não prova estado real do RPC instalado |
| A-05 segundo recebimento | resultado duplicado/recebimento adicional é separado e há reconciliação; lifecycle posterior serializa o charge | Aprovada com ressalvas | `src/app/api/webhooks/asaas/route.ts:137-145`, migration `202611220255_same_asaas_charge_event_lifecycle.sql`; falta concorrência real |
| A-06 cron de boletos mascarando RPC | erros de seleção viram `failed` e o handler responde 503 | Aprovada | `src/lib/bank/boleto-charge.ts:83-127`, `src/app/api/cron/boletos/route.ts:9-15`; o teste selecionado de observabilidade passou |
| A-07 vencidas fora da emissão | fila inclui parcelas abertas vencidas e a data é ajustada para hoje | Aprovada com ressalvas | `202611150193_audit_remediations.sql:106-137`, `src/lib/bank/boleto-charge.ts:57-60`; a regra de encargos/data ainda requer aprovação de produto e banco |
| A-08 snapshot incompleto | snapshot compara excedente, teto e resultado detalhado | Aprovada | `202611150193_audit_remediations.sql:80-104`; teste local passou, sem execução da função |
| A-09 head-of-line na fila de IA | RPC filtra pendências antes do limite e usa claim com expiração | Aprovada | `202611150193_audit_remediations.sql:165-227`, `src/app/api/cron/analise-ia/route.ts`; não foi medido custo/concorrência |
| A-10 `submitted`/`in_review` | queue inclui ambos e o worker reivindica item | Aprovada com ressalvas | `202611150193_audit_remediations.sql:175-201`; é necessário confirmar o contrato com claim humano concorrente |
| A-11 MFA antes de invite admin | dois callers fazem a checagem, mas `field.ts` ainda convida antes da RPC que valida o privilégio | Aprovada com ressalvas | `src/app/actions/operator-team.ts:25-39`, `src/app/actions/field.ts:104-127`; o teste cobre apenas parte dos callers e falta prova HTTP/RPC real |
| A-12 permissões de CI | workflows usam `contents: read`, publicam artefato explícito e não fazem fallback de release | Aprovada | `.github/workflows/docker.yml:12-14,72-75`, `.github/workflows/vision.yml:12-14,64-74`; não foi executado GitHub Actions |
| A-13 documentação divergente | limites do worker de visão agora coincidem com compose | Aprovada com ressalvas | `docs/operacao-visao.md:12-21`, `deploy/vision/docker-compose.yml:14-24`; status operacional de Asaas e aplicação de migrations continuam não verificáveis |

### Recomendações anteriores que não devem ser repetidas sem revisão

- **Rejeitada:** renomear o filtro “A vencer” para “Em aberto”. A implementação atual diferencia “Em atraso”, “A vencer” e “Pagos” em `src/app/cliente/(app)/pagamentos/payment-history.tsx:13-19`; trocar o texto reduziria precisão sem evidência de incompreensão.
- **Aprovada com ressalvas:** remover “Mural”, “Ranking” ou módulos inteiros da aplicação. O produto pode ocultar esses itens da navegação inicial, pois `PRODUCT.md:9` os coloca fora da experiência inicial, mas as rotas não devem ser excluídas sem decisão de produto.
- **Aprovada:** manter IA como sugestão e decisão humana. Não há justificativa para adicionar pontuação, recusa ou bloqueio automático.

## Achados independentes

### IR-01 — O estado auditado não é um candidato de release reproduzível

**Prioridade:** P0 de governança de release.  
**Decisão:** Necessita investigação adicional.

O worktree tem 445 entradas de status, 52 migrations e 132 testes modificados/não rastreados. Entre elas está `supabase/migrations/202611220237_document_storage_vender_capability.sql`, que não está no índice do Git, embora altere uma policy de documentos. O HEAD é uma branch de feature, não o commit limpo usado na auditoria anterior.

**Impacto:** não é possível afirmar qual código, migration ou teste acompanha uma imagem publicada; uma correção de segurança pode existir somente no disco local.  
**Menor solução:** criar um candidato de release limpo, listar explicitamente migrations incluídas, gerar o artefato desse commit e atualizar a auditoria com o SHA.  
**Aceitação:** árvore limpa; `git ls-files` contém migrations e testes necessários; diff revisado; migrations executadas em banco isolado na mesma ordem; artefato e rollback apontam para o mesmo SHA.

### IR-02 — `/operador` pode ser uma entrada sem página

**Prioridade:** P1 potencial.  
**Decisão:** Necessita investigação adicional.

Não existe `src/app/operador/page.tsx`. O proxy redireciona `/` do host administrativo para `/operador/fila`, mas não há regra equivalente para `/operador` (`src/proxy.ts:123-137`). `PRODUCT.md` documenta o painel como `/operador`.

**Impacto:** bookmark ou link digitado pode gerar 404 mesmo que o host raiz funcione.  
**Menor solução:** validar em runtime; se confirmado, redirecionar `/operador` para a fila/concilição conforme o papel ou documentar oficialmente somente o host raiz.  
**Aceitação:** GET sintético para `/operador` com operador admin, analyst e finance tem destino válido e preserva host, sessão e query string.

### IR-03 — “Conta” do cliente concentra descoberta demais

**Prioridade:** P1 de UX.  
**Decisão:** Aprovada com ressalvas.

`CustomerNav` expõe somente quatro destinos (`src/app/cliente/(app)/customer-nav.tsx:8-12`). “Conta” marca como relacionadas atendimento, documentos, ajuda, finanças, lojas, simulação, segurança, avisos, indicação, histórico e oportunidades.

**Impacto:** tarefas urgentes de suporte, documentos e segurança ficam escondidas atrás de um agrupador genérico.  
**Menor solução:** manter quatro itens se isso for necessário ao mobile, mas promover “Ajuda/Atendimento” e “Documentos” contextualmente e reduzir o conteúdo de Conta por tarefa, não por tipo de tela.  
**Aceitação:** teste com clientes sintéticos encontra pagamento, contrato, recibo e atendimento sem abrir mais de uma camada; links contextuais permanecem estáveis.

### IR-04 — A navegação da loja contradiz o escopo inicial do produto

**Prioridade:** P2 de arquitetura da informação.  
**Decisão:** Aprovada.

`PRODUCT.md:9` afirma que ranking e mural ficam fora da experiência inicial da loja, mas `src/lib/store/navigation.ts:74,83-86` expõe “Metas e ranking” e “Mural da equipe” no menu.

**Impacto:** cria expectativa sobre recursos fora do escopo e aumenta ruído no primeiro contato.  
**Menor solução:** remover somente esses itens da navegação inicial, preservando as rotas para acesso explícito/administrativo se continuarem necessárias.  
**Aceitação:** perfil padrão da loja não vê os itens; links legados autorizados continuam funcionando; nenhum dado ou funcionalidade é excluído.

### IR-05 — “Fichas online” está agrupado com “Solicitações”

**Prioridade:** P2 de nomenclatura.  
**Decisão:** Aprovada com ressalvas.

`src/lib/store/navigation.ts:30-35` transforma “Solicitações” em módulo com “Solicitações” e “Fichas online”. O plano de navegação posterior separa captação inicial de proposta de crédito.

**Impacto:** o usuário pode interpretar uma ficha de captação como proposta já enviada à análise.  
**Menor solução:** manter as URLs, mas separar a entrada de captação no grupo de Atendimento e usar descrição explícita (“ficha recebida pelo link”).  
**Aceitação:** usuário de loja entende a diferença em teste de nomenclatura; retornos e favoritos preservam as URLs existentes.

### IR-06 — “Relatórios” reúne tarefas diferentes e ainda esconde abas em “Mais opções”

**Prioridade:** P2 de descoberta.  
**Decisão:** Aprovada com ressalvas.

O grupo “Resultados” do operador reúne painel gerencial, financeiro, safra, saúde das lojas, indicadores, funil, atendimento, avaliações e montagem de relatório (`src/components/app-shell.tsx:169-174`). Módulos extensos ainda empurram abas para “Mais opções” (`src/components/app-shell.tsx:208-209,263-266`).

**Impacto:** nomes genéricos e abas heterogêneas aumentam cliques e dificultam o modelo mental do operador.  
**Menor solução:** criar uma página-índice orientada por tarefas (“Financeiro”, “Saúde das lojas”, “Atendimento”), sem nova camada de submenus profundos.  
**Aceitação:** cada destino tem uma categoria única, o operador encontra um relatório em teste de primeira tentativa e o menu não aumenta o número de níveis.

### IR-07 — Listas buscam milhares de registros para mostrar 50

**Prioridade:** P1 de performance/escalabilidade.  
**Decisão:** Aprovada.

`src/app/loja/solicitacoes/page.tsx:63` carrega até 5.000 solicitações; depois filtra/slice a página de 50 em `:116-119` e calcula validade, vendas e contratos para o conjunto grande (`:69,99-102`). O operador carrega até 3.000 em `src/app/operador/solicitacoes/page.tsx:34-38` antes da paginação.

**Impacto:** latência, memória e custo de consultas crescem com a carteira; filtros e badges podem ficar lentos antes de a tabela aparecer.  
**Menor solução:** mover paginação, filtros e contagem para query/RPC; buscar dados auxiliares somente dos 50 IDs visíveis.  
**Aceitação:** a resposta principal nunca carrega milhares para uma página de 50; filtros têm contagem correta; teste de carga sintético mede tempo e número de queries em 10 mil solicitações.

### IR-08 — Linhas de tabela abrem drawer sem interação de teclado

**Prioridade:** P1 de acessibilidade.  
**Decisão:** Aprovada.

`src/app/operador/solicitacoes/applications-table.tsx:48` usa `onClick` em `<tr>` sem foco/tecla. O drawer em `:57-60` usa backdrop e `role="dialog" aria-modal="false"`, mas não prende o foco nem torna o conteúdo atrás inerte.

**Impacto:** usuários de teclado podem não abrir a prévia pela área clicável e podem tabular para o conteúdo atrás do drawer.  
**Menor solução:** deixar a ação explícita em link/botão nativo; para o drawer, usar `<dialog>` modal ou foco preso + fundo inerte.  
**Aceitação:** Tab/Enter/Esc percorrem o fluxo sem alcançar o fundo; leitor de tela anuncia nome, estado e ação de fechamento.

### IR-09 — Tabelas reais não declaram `scope="col"`

**Prioridade:** P2 de acessibilidade.  
**Decisão:** Aprovada.

Há `<th>` sem escopo em `src/app/operador/painel/page.tsx:178`, `src/app/operador/solicitacoes/applications-table.tsx:44-47` e `src/app/loja/consultas/historico/consultation-table.tsx:25-27`. O catálogo em `docs/design/catalogo.html:81-82` já demonstra o padrão.

**Impacto:** a associação entre cabeçalhos e células fica dependente de inferência do navegador, sobretudo quando a tabela vira card no mobile.  
**Menor solução:** adicionar `scope="col"` aos cabeçalhos de coluna e cobrir o contrato em teste estático/DOM.  
**Aceitação:** todas as tabelas de produção têm escopo de coluna; check automatizado falha quando um novo `<th>` de coluna não o possui.

### IR-10 — Foco da paleta de comandos é removido e opções dependem de `<li onClick>`

**Prioridade:** P2 de acessibilidade.  
**Decisão:** Aprovada com ressalvas.

`src/styles/loja-wave.css:273` aplica `outline: none` ao input da paleta. `src/components/shell/command-palette.tsx:77-80` usa `<li role="option" onClick>`; o teclado funciona pela lógica do input, mas não há teste de ativação real da opção por tecnologia assistiva.

**Impacto:** foco pode ficar invisível em alto contraste e a interação customizada pode divergir do padrão combobox.  
**Menor solução:** substituir `outline: none` por foco visível; manter o combobox apenas com contrato completo e teste de Arrow/Enter/aria-activedescendant.  
**Aceitação:** foco visível em teclado; opção ativa é anunciada; Enter e clique produzem o mesmo destino.

### IR-11 — Formulário de rua não usa autocomplete semântico

**Prioridade:** P2 de esforço operacional.  
**Decisão:** Aprovada com ressalvas.

Em `src/app/rua/nova/field-form.tsx:117-152`, nome, nascimento, e-mail e endereço não têm tokens `autocomplete` padronizados; o nome usa `autoComplete="off"`.

**Impacto:** em celular, aumenta digitação, erro e tempo de preenchimento da ficha.  
**Menor solução:** adicionar tokens apropriados (`name`, `bday`, `email`, `postal-code`, `street-address`, `address-line1`, `address-level2`, `address-level1`), mantendo `off` somente onde houver justificativa de privacidade.  
**Aceitação:** autofill não preenche campo errado, não expõe CPF indevidamente e o fluxo continua validando no servidor.

### IR-12 — O build depende de rede para fonte crítica

**Prioridade:** P1 de entrega.  
**Decisão:** Aprovada com ressalvas.

`pnpm.cmd build` falhou ao buscar Manrope em `fonts.googleapis.com`, pelo import de `src/app/layout.tsx`. O workflow pode ter rede, mas a validação local e a reprodutibilidade do artefato ficam dependentes de um serviço externo.

**Impacto:** uma indisponibilidade de CDN impede build e pode bloquear rollback/QA, mesmo sem alteração de código da aplicação.  
**Menor solução:** self-host do arquivo de fonte já aprovado ou definir um processo de build que não dependa de download transitório.  
**Aceitação:** build em ambiente sem acesso externo à fonte passa; hash/versão do asset é revisável; o visual não muda sem decisão de design.

### IR-13 — Navegação e estilos têm contratos paralelos

**Prioridade:** P3 de manutenção.  
**Decisão:** Necessita investigação adicional.

O operador monta a navegação diretamente em `src/components/app-shell.tsx:143-180`, enquanto a loja usa `src/lib/store/navigation.ts:17-92`. Há famílias CSS paralelas (`.button-primary`, `.ob-btn`, `.capp-button` e estilos específicos) e sobreposições em `globals.css`, `skin.css`, `loja-wave.css` e `operador-wave.css`.

**Impacto:** uma nova tela precisa ser registrada em lugares diferentes; mudanças visuais podem corrigir uma área e quebrar outra.  
**Menor solução:** antes de refatorar, documentar contratos de navegação, feedback e componentes; depois consolidar somente tokens e metadados compartilhados. Não criar uma tabela ou shell universal sem prova de ganho.  
**Aceitação:** uma rota nova tem uma fonte clara de metadados; testes cobrem visibilidade por papel; nenhuma área perde sua identidade ou regra de segurança.

### IR-14 — Convite privilegiado pode ocorrer antes da validação final de MFA

**Prioridade:** P0 de segurança operacional.  
**Decisão:** Aprovada com ressalvas.

`saveFieldAgent` exige operador administrador, mas em `src/app/actions/field.ts:104-127` cria o cliente administrativo e chama `findOrInviteUser` antes de `set_field_agent`. A RPC ainda pode rejeitar o privilégio por MFA/política de banco. O convite é efeito externo e não deveria acontecer quando a operação já será negada.

**Impacto:** convite de acesso pode ser enviado sem que a associação privilegiada seja autorizada; a inconsistência também dificulta auditoria e reversão.  
**Menor solução:** consultar a exigência de MFA antes do cliente admin, ou mover a autorização efetiva para uma operação transacional que não convide antes da validação. Auditar todos os callers de `createSupabaseAdminClient` que convidam usuários.

**Aceitação:** operador sem AAL2 não produz convite; operador autorizado produz convite e associação; ambos os caminhos têm teste de ação e de RPC.

### IR-15 — Capacidades de criação e edição de clientes não estão alinhadas

**Prioridade:** P1 de autorização.  
**Decisão:** Necessita investigação adicional.

`customers_insert` permite `vender` **ou** `clientes` em `202611150193_audit_remediations.sql:39-46`, enquanto a migration posterior exige `vender` **e** `clientes` para `UPDATE` (`202611220253_store_selling_data_capability.sql:13-18`). Isso pode ser uma regra de produto válida, mas não está documentado nem coberto para inserção.

**Impacto:** um papel pode criar um cadastro que não consegue editar, ou uma alteração futura pode abrir escrita além do contrato pretendido.  
**Menor solução:** decidir e documentar a matriz de capabilities; alinhar policies, actions e testes SQL sem ampliar permissão por conveniência.

**Aceitação:** matriz aprovada para operador, vendedor e clientes; casos permitidos e negados passam em banco isolado com duas unidades.

### IR-16 — O limite de documentos usa tamanho declarado, não tamanho observado

**Prioridade:** P1 de segurança/performance.  
**Decisão:** Necessita investigação adicional.

O worker limita `file_size_bytes` antes de baixar em `src/app/api/cron/analise-ia/route.ts:29-46` e `src/lib/ai/statement-extraction.ts:33-46`, mas depois aceita `blob.arrayBuffer()` sem comparar o tamanho real com o limite. A integridade de `mime_type` também não é demonstrada pelo conteúdo.

**Impacto:** metadado adulterado pode ampliar memória, custo de OCR/IA e duração do cron, ainda que as policies do Storage estejam corretas.  
**Menor solução:** validar o tamanho real do blob e assinatura/MIME antes de acumular ou enviar; preferir metadados derivados de upload controlado. Não alterar o limite de produto sem medição.

**Aceitação:** objeto acima do limite declarado é rejeitado, registrado e não chega ao OCR/IA; teste cobre tamanho declarado menor que o real e MIME incompatível.

### IR-17 — Aceite de contrato pode ocultar falha na emissão da entrada

**Prioridade:** P0 financeiro/operacional.  
**Decisão:** Aprovada com ressalvas.

Em `src/app/api/contratos/aceite/route.ts:23,41-46` e `src/app/api/cliente/aceite/route.ts:27-29,46-66`, `issueEntryCharge` é capturado por `catch(() => undefined)` após o aceite. A resposta pode ser `accepted` sem deixar evidente se a cobrança foi criada, falhou, ficou incerta ou não está configurada.

**Impacto:** contrato aceito sem entrada emitida pode gerar divergência financeira e retrabalho; o usuário e a operação não recebem um estado recuperável.

**Menor solução:** persistir o resultado da tentativa, distinguir `created`, `failed`, `uncertain` e `not_configured`, registrar alerta e garantir retry idempotente. O aceite jurídico não deve ser desfeito por indisponibilidade financeira, mas a falha precisa ser observável e recuperável.

**Aceitação:** sandbox com Asaas indisponível, timeout, sucesso e repetição produz estados distintos, sem cobrança duplicada e com retry auditável.

### IR-18 — Cron de notificações pode retornar saúde positiva com subrotina falha

**Prioridade:** P1 operacional.  
**Decisão:** Aprovada.

Em `src/app/api/cron/notificacoes/route.ts:171-228,233-240,277-285`, falhas de várias RPCs (`notify_lgpd_due`, anúncios, aprovações, tarefas, restrições, pré-aprovações e promessas) são logadas, mas não entram de forma uniforme em `routineFailureCount`, `failed` ou no heartbeat.

**Impacto:** o cron pode responder 200 e registrar heartbeat saudável enquanto uma rotina de LGPD, vencimento ou promessa não executou.

**Menor solução:** agregar cada erro ao resultado e ao heartbeat; retornar erro operacional quando a execução não for confiável, mantendo idempotência para a próxima rodada.

**Aceitação:** falha injetada em cada RPC altera `failed`, heartbeat e status HTTP; execução sem falhas continua idempotente.

## Pontuação independente

“Não verificado” é intencional quando a inspeção estática não é suficiente para dar nota honesta.

| Categoria | Nota | Justificativa baseada em evidência |
|---|---:|---|
| Experiência do usuário | 6/10 | jornadas principais e próximos passos existem, mas há agrupamentos genéricos e recursos importantes escondidos |
| Organização | 6/10 | domínios estão separados, porém a superfície tem 211 páginas, 76 actions e muitos módulos transversais |
| Navegação | 5/10 | papéis e mobile foram considerados; cliente/operador ainda têm excesso e possível entrada `/operador` inválida |
| Design visual | Não verificado | tokens e componentes consistentes aparecem no código, mas não houve navegador/contraste renderizado |
| Consistência | 6/10 | há tokens e padrões reutilizados, mas tabelas, CSS e navegação têm contratos paralelos |
| Acessibilidade | Não verificado | há skip link/foco em partes do sistema, mas os achados IR-08–IR-11 exigem QA real |
| Funcionalidade | Não verificado | 93 testes selecionados passaram; a suíte completa não executou asserções e integrações não foram homologadas |
| Arquitetura | 6/10 | separação por painéis, contexts e RPCs é boa; migrations, nav e estilos aumentam acoplamento operacional |
| Segurança | 5/10 | remediações fortes estão no código, mas há convite antes da validação final, matriz de capabilities ambígua e limite de documentos baseado em metadado; RLS/Storage real não foram executados |
| Performance | Não verificado | há risco estático de cargas 5.000/3.000, mas não houve medição de rede, CPU ou DOM |
| Escalabilidade | 5/10 | paginação visual existe, mas algumas consultas carregam milhares antes de paginar |
| Manutenibilidade | 5/10 | 249 migrations e 445 mudanças no worktree dificultam proveniência; duplicação visual/navegação é controlável |
| Prontidão para produção | Não verificado | faltam banco isolado, browser QA, Asaas sandbox comprovado, build independente de rede e árvore de release limpa |

## Plano consolidado e priorizado

| Fase | Tarefa | Prioridade | Arquivos/áreas | Dependências e risco | Critério de aceitação |
|---|---|---|---|---|---|
| 1. Crítico | formar release candidate limpo e reconciliar migrations | P0 | Git, `supabase/migrations`, `tests`, workflows | requer decisão sobre todas as mudanças locais; alto risco se corrigido por cherry-pick parcial | SHA único, árvore limpa, migrations/testes rastreados e artefato de rollback do mesmo SHA |
| 1. Crítico | executar RLS/Storage e cenários financeiros em Supabase isolado | P0 | SQL, `tests/db`, webhook Asaas | exige banco sintético; não tocar produção | duas unidades/papéis cobertos; Storage, customer write, resubmissão, chargeback e segundo recebimento passam |
| 1. Crítico | validar entrada `/operador` e hosts em HTTP | P1 | `src/proxy.ts`, rotas de operador | depende de servidor local/QA | `/`, `/operador`, `/operador/fila` e `/operador/conciliacao` têm destino por papel |
| 1. Crítico | tornar build independente de download de fonte | P1 | `src/app/layout.tsx`, assets, pipeline | decisão visual sobre asset; risco baixo se o arquivo for fixado | build passa sem acesso a `fonts.googleapis.com` |
| 1. Crítico | fechar efeitos externos antes de autorização e cobrança | P0 | `src/app/actions/field.ts`, APIs de aceite, `src/lib/bank/entry-charge.ts` | exige preservar aceite jurídico e tornar falhas recuperáveis; risco financeiro se feito sem idempotência | MFA é validado antes de convite; emissão tem estado persistido, retry idempotente e alerta |
| 1. Crítico | validar objeto real e matriz de capabilities em banco isolado | P0/P1 | worker de IA, upload/Storage, migrations de `customers`, `tests/db` | depende de fixtures sintéticas; risco de rejeitar arquivos legítimos se o MIME for inferido incorretamente | tamanho/MIME reais são validados; permissões de criar/editar estão documentadas e testadas |
| 2. Navegação | separar Fichas online de Solicitações e retirar Ranking/Mural do menu inicial | P1 | `src/lib/store/navigation.ts`, testes de navegação | preservar URLs e permissões; risco médio de links legados | teste de primeira tarefa confirma a distinção; nenhuma rota é removida |
| 2. Navegação | organizar Relatórios por tarefa e reduzir Conta do cliente | P1 | `src/components/app-shell.tsx`, `customer-nav.tsx`, páginas de destino | depende de teste com papéis reais; risco de esconder ações | cada tarefa crítica tem entrada direta/contextual e no máximo uma camada de descoberta |
| 3. Fluxos | corrigir linha clicável, drawer, foco e headers de tabela | P1 | `applications-table.tsx`, `painel/page.tsx`, `consultation-table.tsx`, CSS | baixo risco se semântica nativa for preservada | teclado, Esc, foco, leitor de tela e `scope="col"` verificados em QA |
| 3. Fluxos | adicionar autocomplete semântico ao formulário de rua | P2 | `src/app/rua/nova/field-form.tsx` | validar privacidade/autofill em celular | preenchimento reduzido sem mistura de dados e com validação server-side |
| 4. Visual | documentar e consolidar tokens/feedback antes de mexer no CSS duplicado | P2 | `globals.css`, `skin.css`, `loja-wave.css`, `operador-wave.css`, componentes UI | não fazer refatoração ampla; risco alto de regressão visual | contrato único de foco, erro, loading, vazio e toast; snapshots/QA por painel |
| 5. Técnico | mover filtros/contagens das listas de 5.000/3.000 para banco e buscar auxiliares por página | P1 | `src/app/loja/solicitacoes/page.tsx`, `src/app/operador/solicitacoes/page.tsx`, `src/lib/queries/applications.ts` | requer preservar busca, filtros e autorização; risco médio de contagem divergente | página de 50 não carrega milhares; consultas e latência ficam limitadas e testadas |
| 6. Segurança/performance | reauditar policies e claims no banco aplicado; medir filas/cron/conexões | P0/P1 | migrations, `tests/db`, health/cron | exige ambiente isolado e métricas | invariantes de tenant, idempotência e falhas retornam estados observáveis |
| 6. Segurança/performance | tornar subrotinas do cron de notificações observáveis | P1 | `src/app/api/cron/notificacoes/route.ts`, heartbeat e testes | risco baixo; preservar idempotência e semântica de retry | qualquer RPC falha altera `failed`, heartbeat e resultado operacional |
| 7. QA/homologação | executar suíte completa, browser e sandbox Asaas | P0 antes de release | testes, quatro hosts, câmera simulada/dispositivo real disponível | ambiente Windows atual bloqueia runner; não usar dados reais | lint, tipos, testes, SQL, build, 360/390/768/1280/1440 px, teclado e integrações sandbox aprovados |

## O que não foi verificado

- aplicação das migrations no Supabase da VPS;
- RLS/PostgREST/Storage real com duas unidades e dois papéis;
- Asaas, bureau, WhatsApp, e-mail, Web Push e worker de visão reais;
- fluxo visual no navegador, leitores de tela, zoom, contraste renderizado, touch, câmera e console/network;
- concorrência PostgreSQL entre baixa, acordo, cancelamento, webhook e repasse;
- tempos de resposta, memória, tamanho do DOM, Lighthouse e carga multiusuário;
- execução integral de `pnpm.cmd test`, bloqueada por `spawn EPERM` antes das asserções;
- build em ambiente com fonte local ou rede permitida;
- produção, publicação, migration ou deploy.

## Veredito final

A direção correta é incremental: preservar regras, integrações e painéis existentes; fechar a prova operacional; simplificar a arquitetura de informação; corrigir acessibilidade e reduzir consultas superdimensionadas. Não recomendo redesign total, troca de provedor, nova camada arquitetural ou remoção de funcionalidades nesta etapa.

O próximo gate é técnico e objetivo: **release candidate limpo + migrations verificadas em banco isolado + browser QA + artefato buildável sem dependência transitória**. Só depois desse gate as notas de produção, funcionalidade, acessibilidade, performance e visual podem deixar de ser “Não verificado”.


## Revisão atual

25/11/2026 · `feat/branch-store-commerce-onboarding` · HEAD `b1bd14fd2864158e19ef9f92c81e31a35bc6bc04` e alterações locais.

**Veredito.** Evoluir por fluxo. A operação de balcão, a fila de análise e as quatro abas do cliente têm estrutura aproveitável. Corrigir primeiro os efeitos financeiros e de autorização, a paridade do CSV, a entrada do operador e a prévia por teclado. A pontuação parcial é **5,9/10** em oito categorias observáveis. A prontidão para produção permanece **não verificada**. [Notas e justificativas](EXECUTIVE-SUMMARY.md).

O material preexistente em `docs/audit/` era apenas o parecer acima, preservado integralmente como registro anterior. A revisão leu esse parecer, confrontou os 13 achados da Etapa A em [docs/auditoria](../auditoria/2026-11-15-271af39d9bf0b46455bfacdfb5aa9d91730c1a54/04_ACHADOS.md) e examinou a [proposta de navegação de 23/11](../superpowers/plans/2026-11-23-navegacao-e-jornadas-crediario.md). A revisão atual também gera as 13 peças de auditoria solicitadas. Os vereditos abaixo orientam o plano consolidado.

### Evidência atual

| Coleta | Resultado | Limite |
| --- | --- | --- |
| Árvore de trabalho | 446 entradas no status padrão na coleta, incluindo 52 migrations e 132 itens de teste alterados ou não rastreados. 211 páginas, 78 handlers, 76 arquivos de actions, 249 migrations e 61 arquivos SQL de teste no disco | HEAD identifica a base. O conjunto local inclui trabalho fora do índice |
| `pnpm.cmd test` | 893 passaram, zero falhas e zero ignorados. Saída 0 | Lógica local, regressões, verificações textuais e mocks |
| `pnpm.cmd typecheck` | Saída 0, route types gerados | Verificação estática |
| `pnpm.cmd lint` | Saída 1 com `ELIFECYCLE`, sem diagnóstico conclusivo na saída coletada | Resultado distinto do PASS histórico. Sem atribuição a arquivo ou regra |
| `pnpm.cmd build` | Iniciado e encerrado na interrupção das execuções Node. Resultado inconclusivo | Falha de fonte do parecer histórico não foi reproduzida nesta coleta |
| `pnpm.cmd audit --json --registry=https://registry.npmjs.org` | Saída 0 e zero advisories nas cinco severidades retornadas | Dependências npm consultadas. Imagens, Python e configuração ativa fora da coleta |
| `node tests/e2e/38-auditoria-ux.mjs http://127.0.0.1:3187` | 32 verificações do roteiro passaram, saída 0. Contraste de elementos selecionados da análise e fila, atalho, skip link, layout de cadastro e foco nas etapas | Prévia de leitura com fixtures e filtro de erros externos do próprio roteiro |
| Edge/CDP por inspeção | Loja e operador em 1280 px. Solicitações, Fichas, cliente Início/Conta/Pagamentos e Rua em 390 px. Zero excesso de largura do documento nas oito amostras | Fixture e dimensões indicadas. Barra fixa, todos os alvos, zoom e leitores de tela ainda pendentes |
| Interação e HTTP adicionais | `/operador` 404, `/operador/fila` 200. Enter sobre o nome abriu a prévia, Tab saiu para o fundo e Escape fechou com retorno de foco. Atendimento direto renderizou. Uma segunda tentativa de medir o clique de Início foi inconclusiva porque o roteiro não encontrou o link a tempo | Prévia, sem hosts de produção, sessão real, escrita ou integração |
| Postgres, RLS, Storage, serviços e carga | Sem execução atual | Prova necessária em ambiente isolado com dados sintéticos |

A execução Node e as janelas de teste foram encerradas a pedido do usuário. O Graphify existente foi consultado como mapa e confrontado com arquivos atuais. Context7 foi consultado para `next/font` e paginação Supabase. O registro [de release de 16/11](../qa/2026-11-16-release-e-homologacao.md) e o plano de 23/11 documentam CI, SQL e QA históricos. Esses resultados pertencem às respectivas revisões. A situação financeira ponta a ponta seguia pendente no registro de 16/11.

### Vereditos sobre a Etapa A

A classificação avalia a recomendação. A última coluna registra a situação do controle na base observada.

| Item | Classificação | Confronto |
| --- | --- | --- |
| A-01 · Storage por unidade | Aprovada com ressalvas | Helper de existência e policy por capacidade aparecem nas migrations 193 e 237. A 237 está fora do índice. Validar A/B no Storage isolado e manter auditoria de leitura |
| A-02 · Escrita direta em clientes | Aprovada com ressalvas | Action/RPC e UPDATE convergem em vendedor com capacidade de clientes. INSERT segue aceitando uma ou outra. Resolver caso do vendedor e do caixa antes de harmonizar policies |
| A-03 · Visibilidade do reenvio | Aprovada com ressalvas | Wrapper da migration 206 e bloqueio/escopo na 195. Já existem cenários com outra unidade, outro vendedor e caixa em `tests/db/audit-remediations.sql:80–115`. Executá-los no candidato |
| A-04 · Chargeback para revisão | Aprovada com ressalvas | Webhook invoca revisão, mas o RPC procura IDs atuais de parcela, entrada ou mensalidade. Conferir cobrança substituída/alvo não resolvido antes de considerar a correção completa |
| A-05 · Recebimento adicional | Aprovada com ressalvas | Migrations 244 e 255 e webhook distinguem ciclo por cobrança e obrigação já paga. Manter verificação concorrente no Postgres e sandbox |
| A-06 · Cron de boletos reporta erro | Aprovada | Erros das seleções contabilizados e HTTP 503 em falha. Cobertura local. Preservar em mudanças de job |
| A-07 · Recuperação de vencidas | Aprovada com ressalvas | Vencidas entram na fila. Data é ajustada para hoje. Validar tratamento dos encargos anteriores à emissão antes de alterar o valor ou declarar correção |
| A-08 · Snapshot comparável | Aprovada | Migration 193 compara excedente e JSON detalhado. Executar o caso SQL no candidato e conservar o histórico da decisão |
| A-09 · Filtrar pendência antes do limite | Aprovada | Migration 193 e workers usam seleção de pendências e claim. Verificar frequência, concorrência e custo de repetição no ambiente isolado |
| A-10 · Parecer para assumidas | Aprovada com ressalvas | Parecer inclui `submitted` e `in_review`. Aprovação automática mantém o recorte `submitted` com lock. Rejeita-se travar a análise humana à espera da IA |
| A-11 · Obrigação de MFA antes do convite | Aprovada | Guarda presente em fluxos de equipe de operador e loja. `saveFieldAgent` ainda ordena convite antes da associação autorizada. Tratar como P1 de efeito externo, sem presumir elevação de papel |
| A-12 · Menor privilégio no CI | Aprovada com ressalvas | `contents: read` e remoção do fallback já presentes. `packages: write` segue no workflow inteiro e login do GHCR precede criação do artefato. Limitar ao job que publica |
| A-13 · Documentação operacional | Aprovada | Fila paginada e limites de CPU/memória do worker coincidem com os arquivos atuais. Conferência do ambiente instalado segue para homologação |
| Higiene · Cinco actions sem hit | Necessita investigação adicional | Buscar consumidores e contratos de integração/dinâmicos antes de propor remoção. Plano histórico, seção P3 |

Referências adicionais em [Segurança](SECURITY-AUDIT.md), [Arquitetura](ARCHITECTURE-AUDIT.md) e [Funcional](FUNCTIONAL-AUDIT.md).

### Vereditos sobre o parecer independente anterior

| Item | Classificação | Decisão atual |
| --- | --- | --- |
| IR-01 · Candidato reproduzível | Aprovada com ressalvas | Congelar candidato em checkout isolado. Candidato e seu artefato têm o mesmo SHA. Rollback tem SHA anterior próprio e compatibilidade de schema. A sujeira local é contexto de coleta, sem exigir reorganização imediata da árvore do usuário |
| IR-02 · Entrada do operador | Aprovada | 404 confirmado na prévia. Consolidar decisão por papel após autenticação e conferir host e parâmetros. Entradas de login, raiz e logo divergem hoje |
| IR-03 · Ajustar Conta do cliente | Aprovada com ressalvas | Início já expõe atalhos diretos. Manter quatro abas e testar descoberta e contexto de Conta em Atendimento/Documentos antes de promover novos destinos |
| IR-04 · Ranking e Mural | Aprovada com ressalvas | Aplicar ao menu, Início e demais primeiras entradas relevantes, preservando acesso autorizado e equipe legada. Exclusão de módulos fica rejeitada |
| IR-05 · Separar Fichas online | Aprovada | Colocar ao lado de Solicitações em Atendimento. Manter URLs e conversão contextual existentes |
| IR-06 · Índice de Relatórios | Necessita investigação adicional | Mais opções é padrão previsto e retém a seleção atual. Primeiro testar busca de destinos por papel. Índice raso só se houver desvio observado |
| IR-07 · Paginar listas no banco | Aprovada com ressalvas | Corrigir população, filtros, ordenação e contagens antes de otimizar. Detalhes já são por página na loja na maioria dos filtros. Cobrir a exceção de contrato pendente e a paridade de CSV |
| IR-08 · Gaveta e teclado | Aprovada | Botão nativo e retorno de foco já existem e foram exercitados. O defeito confirmado é Tab acessar o fundo de uma prévia com backdrop. Reaproveitar diálogo modal e manter o botão atual |
| IR-09 · Escopo dos cabeçalhos | Aprovada com ressalvas | Validar associações reais nas tabelas de trabalho, inclusive na versão móvel. Rejeita-se tratar `scope` como requisito universal de todas as tabelas simples |
| IR-10 · Paleta e foco | Aprovada com ressalvas | CSS retira contorno no tema padrão e há regra específica de alto contraste. Combobox já tem item ativo e teclado básico. Verificar foco nos temas, anúncio e Home/End antes de redesenhar |
| IR-11 · Autocomplete de rua | Rejeitada | Habilitação genérica de nome/nascimento/e-mail em aparelho do vendedor pode trocar os dados da pessoa. Preservar consulta por CEP e medir digitação/retomada antes de mudar identidade |
| IR-12 · Fonte local no build | Aprovada com ressalvas | Verificar origem, licença e cobertura do Manrope local já existente. O download ocorre no build novo. Um rollback com imagem já disponível não usa esse caminho |
| IR-13 · Consolidação de navegação e CSS | Aprovada com ressalvas | Corrigir inconsistências comprovadas nos fluxos piloto. Tokens e metadata da loja já são reutilizados. Rejeita-se criar shell universal ou migrar toda a camada visual |
| IR-14 · Convite MFA | Aprovada | A associação pode negar depois de envio. Checar MFA antes do efeito externo. Cobrir operador sem fator, AAL insuficiente e caminhos autorizados |
| IR-15 · Capacidades de clientes | Aprovada com ressalvas | Divergência confirmada entre INSERT direto e action/RPC/UPDATE. Rascunho pode criar cliente antes de barrar proposta. Matriz de produto define a correção |
| IR-16 · Tamanho/MIME reais | Aprovada | Metadado declarado é armazenado e usado em orçamento. O teto físico do bucket existe. Aplicar limites menores/cumulativos e conferir tipo antes de OCR/IA |
| IR-17 · Estado da emissão da entrada | Aprovada com ressalvas | Três caminhos descartam retorno, incluindo balcão. Já há estados, reserva idempotente e recuperação manual. Expor estado e plano de retomada antes de considerar fila ou novo estado |
| IR-18 · Cron de notificações | Aprovada | Falha isolada de LGPD pode ficar fora de `failed` e do heartbeat saudável. Agregar por criticidade, diferenciar sem canal e preservar idempotência |

**Recomendações transversais.** Manter “A vencer” é **Aprovada** e renomeá-la genericamente para “Em aberto” é **Rejeitada**. A sugestão de texto vem do plano de 23/11 e não da Etapa A. Preservar decisão humana e a exceção opcional existente é **Aprovada**. Melhorar a descoberta com pesquisa e atalhos contextuais é **Aprovada com ressalvas** onde já há acesso curto. Nova interface de Configurações é **Rejeitada** como tarefa duplicada. A coluna única, a busca e os endereços legados já aparecem no código. Ampliar a homologação para sessões, SQL, navegadores e sandbox é **Aprovada**, condicionada a ambiente isolado e ao limite operacional indicado pelo usuário.

### Achados acrescentados ou reclassificados

1. **P1 · CSV da loja ignora “Aguardando documentos”.** A página usa a chave `documentos`. O exportador cai no conjunto geral sujeito à autorização da unidade e inclui CPFs completos. Risco de exportar mais registros do que a ação comunica. Compartilhar semântica e falhar explicitamente para chave desconhecida. Evidência estática. [Filtro](../../src/app/loja/solicitacoes/page.tsx#L29) · [Exportação](../../src/app/loja/solicitacoes/exportar/route.ts#L10).
2. **P1 · Funil mistura escopos.** Propostas e vendas derivam do recorte de loja. Contratos são contados pelo aceite no período sem o mesmo filtro, com erro indistinto de zero. Pactuar coorte e usar um cálculo consistente. Evidência estática. [Funil](../../src/app/operador/solicitacoes/page.tsx#L57).
3. **P1 · Confirmação de rua carrega credencial de fotos no endereço.** Primeiro nome, loja e referência também seguem na URL de sucesso. Retirar credencial e dados pessoais da confirmação, ligar o protocolo à sessão e manter retomada idempotente. Efeitos em logs/referrer continuam sem verificação. [Action](../../src/app/actions/field.ts#L90) · [Página](../../src/app/rua/nova/page.tsx#L17).
4. **P1 · Venda sugere instrumento disponível cedo demais.** A descrição de carnê usa aceite como gatilho mesmo quando o primeiro boleto está pendente. Diferenciar calendário consultável, boleto emitido, Pix Automático e espera. Evidência estática. [Venda](../../src/app/loja/solicitacoes/%5Bid%5D/venda/page.tsx#L90).
5. **P1 · Portal público pode interpretar falha de serviço como expirado.** Resposta malsucedida vira ausência e pede novo link. Manter falha transitória recuperável com a mesma autorização e impedir ação de pagamento enquanto o status estiver indisponível. Evidência estática. [Portal](../../src/app/c/%5Btoken%5D/page.tsx#L35).
6. **P2 · Busca por nome da loja não alcança o conjunto inicial.** A interface promete esse critério, e o filtro final o aceita. O loader restringe primeiro por protocolo e cliente, inclusive na exportação. Corrigir junto da paginação sem ampliar visibilidade. Evidência estática. [Lista](../../src/app/operador/solicitacoes/page.tsx#L137) · [Loader](../../src/lib/queries/applications.ts#L38).
7. **P2 · Chat da solicitação perde a origem.** Detalhe usa parâmetros de retorno e breadcrumb. Mensagem e anexo redirecionam ao caminho sem os filtros. Reaproveitar retorno interno saneado. Evidência estática. [Detalhe](../../src/app/loja/solicitacoes/%5Bid%5D/page.tsx#L177) · [Chat](../../src/app/actions/store-tools.ts#L151).
8. **P1 · Rascunho pode gravar antes da negação.** A ação insere cliente antes de tentar inserir proposta. O caixa padrão tem clientes sem vender. Alinhar guardas e efeitos com a matriz aprovada. Evidência estática, banco não executado. [Action](../../src/app/actions/applications.ts#L94) · [Policies](../../supabase/migrations/202611150193_audit_remediations.sql#L39).
9. **P1 · Revisão financeira sem registro confirmado.** Existem ramos em que o webhook registra resultado de revisão após RPC que pode retornar sem criar pendência, por exemplo quando o identificador atual diverge. Confirmar contrato das cobranças substituídas e dos acordos e dar um estado operacional para alvo não resolvido. Evidência estática. [Webhook](../../src/app/api/webhooks/asaas/route.ts#L57) · [RPC](../../supabase/migrations/202610310015_audit_fixes.sql#L521).

### Plano consolidado

1. **P0 de entrega.** Identificar candidato isolado e versões de schema, artefato e rollback. Congelar também a matriz de papéis e o conjunto de casos sintéticos. Planejar a homologação fora do computador local.
2. **P1 financeiro, autorização e privacidade.** Fechar efeitos de aceite, revisão de pagamento, MFA e escrita parcial. Corrigir CSV e URL da ficha. Usar estados e idempotência existentes e testar cada caso no limite da ação.
3. **P1 de operação.** Corrigir entrada de operador por papel, modalidade da gaveta e orientação de indisponibilidade/boletos. Preservar filtros ao retornar. Validar o que aparece por papel e unidade.
4. **P1 de dados.** Alinhar funil e busca, aplicar filtros antes dos limites e medir consulta em volume sintético. Corrigir saúde dos jobs e validar orçamento real de documentos.
5. **P2 de navegação e visual.** Separar a captação, simplificar entradas de balcão e testar agrupamento de Relatórios e Conta. Reaproveitar o design atual com pilotos de lista, ficha/venda e pagamentos.
6. **Homologação.** Gate com CI, SQL/PostgREST/Storage, browser por papel e unidade, pagamentos em sandbox, concorrência, acessibilidade e carga. Publicação e regras de negócio dependem de aprovação.

[Plano por fase, arquivos, riscos e critérios](REDESIGN-ROADMAP.md) · [Aceitação](ACCEPTANCE-CRITERIA.md) · [Jornadas](USER-JOURNEYS.md) · [Navegação](NAVIGATION-AUDIT.md) · [Design system](DESIGN-SYSTEM-PROPOSAL.md).

### Ponto de retomada

Auditoria e planejamento concluídos com a cobertura registrada. O trabalho desta etapa se restringe a documentação. Banco, migrations, código funcional, dependências, commits e ambientes de produção ficaram fora da execução. Antes de futuras verificações pesadas, definir uma opção autorizada de CI ou QA isolado. As tarefas acima são propostas para decisão e validação posteriores.

