# Status da execução

## Registro de 25/11/2026

Responsável real: Claude Code (Opus 5.5), sessão única, papéis executados em sequência. Sem agentes paralelos ativos salvo indicação.
Branch `fullfocussdev/implementacao-auditoria-20261125`, HEAD `b1bd14f`. O trabalho está **fora do Git** (≈491 modificados, 208 novos, 2 removidos): não há artefato reproduzível por SHA.
Backup do estado inicial: ref local `refs/backup/entrega-20261125-inicio` (`84173fb`), criada com índice temporário; working tree e índice intactos. Restaurar arquivo: `git checkout refs/backup/entrega-20261125-inicio -- <arquivo>`.
Ambiente: Windows, Node 24.22.0, pnpm 12.14.0. Prévia `next dev` já ativa em `127.0.0.1:3100` (processo preexistente, reutilizado; sem `.env.local`, dados fictícios). Sem Postgres/Docker local.

## Fases
- [x] 01 Baseline e arquitetura (2026-11-25)
- [ ] 02 Design system e UX
- [ ] 03 Operador
- [ ] 04 Loja
- [ ] 05 Cliente e rua
- [ ] 06 Backend e segurança
- [ ] 07 QA, desempenho e acessibilidade
- [ ] 08 Integrações em homologação
- [ ] 09 Revisão final

## 01 Baseline
Inventário: 215 páginas (operador 97, loja 59, cliente 21, rua 7), 42 rotas `/api`, 36 outras rotas, 76 arquivos de actions (339 funções exportadas), 252 migrations (55 fora do Git, ordem por nome sem colisão), 64 testes SQL, 159 arquivos de teste Node, 40 roteiros e2e.
Baseline antes de editar: `pnpm.cmd lint` 0 (75 s) · `pnpm.cmd typecheck` 0 (14 s) · `pnpm.cmd test` 988/988 (28 s).
Fonte Manrope local (`src/app/fonts/manrope-latin.woff2` + `OFL.txt`) via `next/font/local`: sem download no build.

Auditorias confrontadas (docs/audit/SECURITY-AUDIT.md):
- P1 MFA em convite: corrigido antes desta sessão (`field.ts` checa MFA antes do cliente admin).
- P1 CSV além do filtro: corrigido antes (REDESIGN-ROADMAP, implementação 25/11).
- P1 credencial na URL de confirmação da rua: corrigido antes (recibo em cookie ligado ao usuário, `rua/nova/page.tsx`).
- P1 orçamento OCR/IA por metadado declarado: **estava aberto, corrigido nesta sessão** (abaixo).
- P1 escrita divergente de cliente (INSERT OR vs UPDATE AND): depende de decisão de produto; não alterado.

Correções desta fase:
- `storedBytesProblem()` em `src/lib/attachment-file.mjs`: confere tamanho real e tipo por magic bytes do objeto baixado. Aplicado em `api/cron/analise-ia/route.ts` (orçamento acumulado usa bytes reais), `lib/ai/statement-extraction.ts` e `lib/ai/document-precheck.ts`. Arquivo divergente não vai a OCR/IA e impede aprovação automática. Testes: `ai-review-cron`, `statement-ocr`, `service-uploads`.
- Texto corrompido (mojibake) em `document-precheck.ts` e logs de `bank/pix-automatic.ts`.
- `tests/e2e/preview-smoke.mjs` reescrito: separa documento principal de iframe (por `frameId`), detecta redirecionamento inesperado e timeout, lista rotas puladas com motivo, cliente sem demo conta como pulado (não aprovado), largura por argumento, Edge padrão no Windows. Veredito puro em `tests/e2e/smoke-classify.mjs` com teste `tests/preview-smoke-classify.test.mjs`.

Build de produção: `pnpm.cmd build` 0 (158 s, sem avisos).

### SQL/RLS em Postgres descartável (resolve o bloqueio anterior)
- Sem Docker: binários nativos PG 17.12 (`@embedded-postgres/windows-x64`) + `pg` instalados **fora do repo**, no scratchpad da sessão. Novo `scripts/run-sql-tests-local.mjs` cria cluster temporário em loopback (porta 54329), carrega `tests/db/_supabase-shim/bootstrap.sql` (auth/storage/papéis/publicação com os nomes e tipos usados), aplica as migrations em transação única cada e roda cada teste com fixtures `-- requires:` em transação revertida. Cluster apagado ao fim.
- Resultado: 252/252 migrations aplicadas; 63/64 testes na 1ª execução. Falha real: `public-payment-link-proof-pause.sql` gravava boleto **durante** a reserva de comprovante e o gatilho `guard_new_customer_charge_during_proof` (migration 225) barrava, corretamente. Fixture reordenado (instruções antes da pausa; asserções mantidas). Agora 64/64.
- Limite: o shim imita Auth/Storage; o job de CI com `supabase start` continua sendo a referência.
- Comando: `PG_BIN=<...>/native/bin PG_MODULES=<...>/node_modules node scripts/run-sql-tests-local.mjs [filtro]`.

### Smoke de navegador (build de produção em `127.0.0.1:3101`, `ENABLE_PRODUCTION_DEMO_PREVIEW=true` só nesse processo)
- 6 larguras (320/360/390/768/1280/1440), 159 rotas estáticas cada: 157 aprovadas em 390+; 2 puladas com motivo (`/loja/tv`, `/operador/demonstracao`).
- Achados e destino: redirecionamentos de aliases legados (`/loja/recebiveis`, `/operador/feriados`, `/cliente/indique` na demo) = contrato, registrados com destino exato; 404 do `<object>` de documento em `/operador/analise` = corrigido (abaixo); overflow 2 px em `/cliente/financas` a 320 px não reproduziu (doc=0 na sonda; medido antes da carga) → espera por `Page.loadEventFired`.
- Cliente sem a flag responde 404 (proteção de produção preservada); com o cookie de painel em produção `/cliente` também fica fechado (correto). O runner manda só `cmp_cliente_demo` na área do cliente.

## 02/03 Design e operador (em andamento)
Correções com regressão:
- **Fila do operador esmagada** (`/operador` a 1280–1440 px: lista numa coluna de 300 px, nome quebrando letra a letra). Causa: alteração local pôs a fila antes do painel lateral, mas o grid `.qb-hero` seguia `300px | 1fr`. Agora `minmax(0, 1fr) 300px` (`operador/fila/queue-board.css`). Teste em `ux-audit-regressions`.
- **Barra lateral com rolagem horizontal** (operador; loja escondia com `overflow-x: hidden`). Causa: grupo `grid gap-px` com trilha implícita `auto` cresce até o rótulo `nowrap`. `globals.css`: `.sidebar-nav > .grid { grid-template-columns: minmax(0, 1fr) }`; reticência já prevista volta a funcionar. Teste em `ux-audit-regressions`.
- **Documento na prévia**: `src/lib/preview/document-src.mjs` → na prévia, `<object>`/`<img>`/links usam `public/previa/documentos/ficticio.{pdf,svg}` (prefixo já permitido); fora da prévia continua `/api/documentos/{id}` (auditado). API privada continua bloqueada. `credit-viewer.tsx`, `document-preview.tsx`, `operador/analise`, `operador/solicitacoes/[id]`. Teste `preview-document-src.test.mjs`.
- Busca das listas truncava o placeholder: `mono.css` `flex: 1 1 320px; max-width: 440px`.
- Prévia 3100 (processo preexistente) não recompila mudanças: validar sempre no build de produção 3101.

## 06 Backend (antecipado)
- IR-18 corrigido: `api/cron/notificacoes` agora nomeia cada RPC de rotina que falhar (`failed_routines`: expiração, LGPD, anúncios, aprovações, tarefas, restrições, pré-aprovações, promessas) no heartbeat (`<nome>_failed`), soma em `failed` e responde 503. `lib/health.ts` aceita `failedRoutines`. `deploy/cron.sh` só registra não-2xx em log (sem retry), então sem efeito colateral. Teste em `cron-observability`.
- IR-17 já tratado antes (aceite retorna `entry_charge`). IR-15 (INSERT OR vs UPDATE AND de cliente) aguarda decisão de produto: não alterado.

## Bug reportado pelo usuário: ótica afiliada (filial) não consegue entrar (2026-11-25)
Investigação em produção **somente leitura** (autorizada pelo usuário): logs do `crediario_supabase-auth-1`, variáveis de URL/template do GoTrue e um SELECT em transação `read only`, sem imprimir e-mails nem segredos.
- Configuração correta: `GOTRUE_SITE_URL`, `GOTRUE_URI_ALLOW_LIST` com os dois hosts, templates de convite/recuperação servidos com 200.
- Três filiais aprovadas em 24/11 (`store_admin` ativo, `parent_store_id` preenchido). Duas aceitaram o convite hoje e **gravaram a senha** (`/verify` 200 e `PUT /user` 200, `encrypted_password` presente). Depois, só falhas `invalid_credentials` em `crediario`. O dono da matriz estava logado no mesmo navegador e entrou com sucesso às 14:42. A terceira filial ainda não aceitou o convite.
- Causa no app: a tela "Defina sua senha" não mostrava o e-mail ativado nem tinha campo `username`. Assim o gerenciador de senhas guardava a senha nova sem o e-mail certo, e quem também usa a matriz no mesmo navegador recebia o par errado no login. A mensagem genérica "Confira o e-mail e a senha" fazia parecer que o e-mail estava errado. No convite direcionado, nem o e-mail nem a ficha diziam que o "e-mail do responsável" tem de ser o endereço convidado.
- Correções: `SetPasswordForm({ email })` mostra o e-mail (somente leitura, `autoComplete="username"`) e, depois de salvar, abre o painel com navegação completa (`window.location.assign("/inicio")`, que leva a `/loja`, `/unidades`, `/operador` ou `/rua`). O login normaliza o e-mail (`trim`/minúsculas) e explica que cada loja/filial tem o próprio login. O template `invite.html` informa o login (`{{ .Email }}`) e que o painel abre direto. O e-mail e a mensagem de erro do convite direcionado orientam usar o e-mail convidado. Teste `tests/invite-first-access.test.mjs`.
- Validação: typecheck ✓, `pnpm test` 1004/1004 ✓, lint ✓.
- **Publicado em 2026-11-25 a pedido do usuário**, sem migration e sem GitHub Actions (bloqueado por cobrança; o usuário proibiu o uso dali em diante). Produção rodava `6387f73` (ramo `ao/boletos-aceite-fixes/release-6387f73`, com a Central de Suporte), divergente deste worktree em 473 arquivos e na migration 264. Por isso a correção foi aplicada sobre o `6387f73` no worktree `../convite-fix-6387f73`, ramo `fix/convite-primeiro-acesso`, commit `35b74bf` (lint, tipos e 906/906 testes). O ramo `release/convite-94ad0bd` no GitHub tem a mesma árvore com os workflows do `main`.
- Imagem `crediario-boletos:release-35b74bf` (`sha256:e843b5a7…`), criada só por cópia sobre `release-6387f73`. A 1ª tentativa deu 500 na prévia isolada (link do `pino` materializado) e foi corrigida antes de tocar a produção. Verificação isolada: saída 0, 22 checagens HTTP 200. Ativada com `activate.sh`. Rollback: `crediario-boletos:rollback-pre-35b74bf` (= `6387f73`). Saúde: `healthy`, `/entrar` 200 nos dois hosts, template de convite com `{{ .Email }}`, sem erros no log. Artefatos em `/opt/crediario-boletos/releases/35b74bf/`.
- Ações em produção pedidas pelo usuário: convite reenviado à 3ª filial (`eab5e141`) e link de recuperação para `oticaperus1@gmail.com` (`ba9b8a89`).
- **Pendente:** este worktree (auditoria) continua sem a Central de Suporte do `6387f73` e com a migration 264 em conflito. Integrar antes de qualquer publicação dele. O template de convite é lido pelo GoTrue no site publicado e só muda após o deploy. As duas filiais com senha gravada podem entrar já com o e-mail convidado, ou usar "Esqueci minha senha".

## Próximo passo
Rebuild → recapturar `/operador`, `/loja/solicitacoes`, celular 390 e escuro → seguir revisão visual por família (02) e jornadas por papel (03–05).

## Execução do plano mestre (26/11/2026)

Base `c0418e0`, release validado anteriormente em produção e staging. Os registros acima são históricos. A execução atual usa o checkout local e o banco descartável, conforme a regra 0.1 do plano.

| ID | Situação | Evidência |
| --- | --- | --- |
| F0-01 | Já resolvido | `git merge-base --is-ancestor 35b74bf HEAD` retornou 0. O merge `234547c` une `616b587` e `35b74bf`. O HEAD contém a Central de Suporte (264), convites e as migrations da auditoria renumeradas (267–269). A validação publicada em `c0418e0` passou lint, tipos, build, 1.130 testes Node e 81 arquivos SQL. |
| F0-02 | Inventário local pronto; conferência remota bloqueada | [Inventário e comandos](../release/migrations-pendentes.md). A confirmação integral requer a lista do responsável pelo banco ou os manifestos de aplicação. |
| F0-03 | Procedimento preparado | [Homologação](../release/homologacao.md) documenta o staging existente, o isolamento esperado, o sandbox e o runner `deploy/run-tests.sh`. A ativação e a prova ponta a ponta no Asaas sandbox seguem abertas em F1-13. |
| F0-04 | Preparo local validado | `deploy/release/prepare.py --dry-run --base cd43518` gerou o manifesto para `39c51ea` e o Dockerfile de cópia. Conferidos o SHA do commit, a imagem de base e o SHA-256 das duas migrations da diferença. Verificação e ativação seguem o runbook da VPS. |
| F0-05 | Feito no checkout | Três workflows movidos para `deploy/legacy-workflows/`. Comandos equivalentes documentados, com teste que protege o diretório ativo. |

Verificação Fase 0: `pnpm.cmd lint` e `pnpm.cmd typecheck` saíram com código 0. `pnpm.cmd test` passou 1.131/1.131. Nenhuma migration foi alterada na fase.

### Fase 1 — Dinheiro e estados travados

| ID | Situação | Evidência |
| --- | --- | --- |
| F1-01 | Feito localmente | Migration `202611260294`, módulos `payoff-charge.ts`, `bundle-charge.ts` e `reserved-boletos.ts`. A reserva permite substituir boletos Asaas rastreados e a baixa desses boletos só é gravada após cancelamento confirmado. Boleto manual e cobrança concorrente continuam bloqueados. SQL reproduziu `unavailable` antes da mudança. Depois, 82/82 arquivos SQL, 28 testes Node focados, lint e tipos passaram. A prova com o Asaas sandbox segue em F1-13. |
| F1-02 | Feito localmente | Migration `202611260295`, recuperação no cron de boletos e três ações na Conciliação. SQL confirma lista, segunda consulta, prazo, geração, ambiente e auditoria. Os mocks cobrem ausência, resposta incompleta, cobrança encontrada e divergências de cliente e valor. Lint, tipos, 1.141/1.141 testes Node e o arquivo SQL `asaas-charge-recovery.sql` passaram. |
| F1-03 | Feito localmente | Migration `202611260296` e ações na Conciliação para confirmar transferência encontrada ou ausência. Para o envio individual, SQL confirma que uma ausência encerra a chave anterior, avança a geração uma vez e audita a decisão. Ações testadas com o Asaas simulado, incluindo página 3, lista incompleta, lista repetida e perfil sem permissão. |
| F1-04 / D1 | Feito localmente | Usuário decidiu que o dono do gateway configura o evento, o prazo (na hora, 7, 15 ou 30 dias) e o tratamento após cancelamento. Migration `202611260298`, Configurações → Comissões da equipe de rua e revisão na Equipe de rua. Padrão inicial: aceite com entrada paga quando houver, prazo imediato e revisão dos casos pagos. SQL confirmou bloqueio antes do aceite/prazo/primeira parcela, conferência do total, permissão e trilha da devolução. Navegador confirmou as opções e o filtro de revisão em desktop e 390 px. Transferência automática segue em F8-28. |
| F1-05 | Feito localmente | Migration `202611260297` usa o próximo dia útil do calendário para multa e juros. Pix, quitação, acordo e baixa manual usam o mesmo cálculo SQL. Prévia, mensagens e emissão de boleto usam o mesmo calendário. Testes provaram os casos de fim de semana e feriado. Boletos antigos e diferenças já pagas seguem para revisão em F14. |
| F1-06 | Feito localmente | Migration `202611260299` retoma a geração mensal a partir da reativação. A página Mensalidades → Conferir cobranças na inatividade lista casos do histórico de suspensão com fatura aberta ou paga. SQL reproduziu a cobrança retroativa e comprovou a correção e a consulta. Faturas existentes seguem para decisão financeira. |
| F1-07 | Feito localmente | Migration `202611260300` reserva as parcelas, valida os termos e só permite formalizar após confirmar o cancelamento dos boletos rastreados no Asaas. Em caso de falha, o operador recebe orientação e o acordo fica pendente. Testes Node e SQL cobrem falha no provedor, termos inválidos, boleto ainda pagável e finalização após confirmação. |
| F1-08 | Feito localmente | Migration `202611260301`, cron de notificações e solicitações da loja e do operador. Aprovações vencidas passam para `expired` na data de Brasília e geram aviso à loja. Métricas históricas preservam as aprovações que expiraram. SQL confirma validade até hoje, aviso único e proteção de vendas concluídas. Teste Node reproduziu o redirecionamento indevido e confirmou cancelamento autorizado de proposta com mensalidade em atraso. |
| F1-09 | Feito localmente | Migration `202611260302`, cron de notificações e controles da entrada. A loja e o financeiro recebem aviso único com atalho para reemitir o Pix. SQL confirmou destinatários e preservação da cobrança pendente. Teste Node confirmou cancelamento prévio, parada se o Asaas não confirmar e reaproveitamento em repetição. |
| F1-10 | Feito localmente | Migration `202611260303`, tela Conciliação → Avisos do Asaas e processador compartilhado com o webhook. O reprocessamento usa evento registrado, ambiente atual e confirmação do provedor. Testes SQL conferiram serialização, permissão e auditoria. Teste Node reenviou o evento registrado após confirmar o recebimento no provedor simulado. |
| F1-11 | Feito localmente | `payment-terms.ts` formata a divisão de centavos na ordem real de emissão. A decisão, o simulador, a proposta e o resumo do contrato mostram as parcelas mais altas no começo e as demais em seguida. Testes Node cobrem divisão exata, um ou mais centavos restantes e a apresentação no resumo do contrato. |
| F1-12 | Feito localmente | Fichas usa `todayInBrazil(-30)`. O teste de página confirma o filtro correto às 23h30 de Brasília. |
| F1-13 | Roteiro preparado, homologação pendente | [Homologação financeira](../qa/homologacao-asaas.md) deixa os passos, dados esperados e campos de evidência para sandbox e produção controlada. Provas locais com respostas simuladas não substituem confirmação na conta do Asaas. |

Validação da Fase 1: `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` (1.156/1.156) e `node scripts/run-sql-tests-local.mjs` (91/91, 284 migrations). A homologação F1-13 permanece pendente.

### Fase 2 — Segurança e privacidade

| Tarefa | Estado | Evidência e próximos passos |
| --- | --- | --- |
| F2-01 | Feito localmente | `proxy.ts` confere `Origin` nas rotas de escrita. `bounded-body.ts` exige JSON nas rotas que esperam JSON. O cookie de sessão do cliente tem prefixo `__Host-` e aceita a versão antiga durante a janela de ativação configurada. Testes com `NextRequest` conferiram os hosts permitidos, outros subdomínios, origem ausente, cron, webhook e janela do cookie. A variável de transição consta no [roteiro de homologação](../release/homologacao.md). |
| F2-02 / D9 | Limites e Turnstile feitos localmente | Migration `202611260304`, até 40 pedidos válidos por origem por hora e 3 confirmações por telefone em 24 h. A ficha conserva o link quando a mensagem atinge o limite. Turnstile confere token, ação e host antes da ficha ou do pedido de código/link. Testes cobrem bloqueio antes de gravar ou enviar mensagens, erro do provedor e repetição. A configuração do widget e a prova com o Cloudflare seguem em homologação. |
| F2-03 | Feito localmente | Migration `202611260305`, ativação em `/entrar/ativar` e exigência sem opção de desligar. Node testou redirecionamento sem fator, verificação da sessão e fluxo Auth em fixture. SQL testou bloqueio no `aal1`, leitura do próprio papel para ativação e acesso normal no `aal2`. E2E foi adaptado para o fluxo nativo da conta sintética e passou na verificação de sintaxe. Falta executar o E2E com o Auth isolado. |
| F2-04 | Privilégios corrigidos localmente | Catálogo descartável mostrou `EXECUTE` para anônimo em 11 RPCs administrativas e 17 funções privadas. Migration `202611260306` restringe as funções existentes e os privilégios padrão. `rpc-anonymous-privileges.sql` verifica a lista permitida e que uma nova função nasce sem acesso anônimo. A lista de schemas efetiva do PostgREST continua pendente de evidência externa, em conjunto com F2-16. |

| F2-05 | Feito localmente | As rotas de exportação registram autor, filtros permitidos, unidade e número de linhas antes do download. CSV mascara CPF por padrão. A opção de CPF completo nas listas de clientes exige MFA recente na rota e no banco. A exportação de vendas pagas exige permissão financeira. Testes conferiram cobertura das rotas e a migration `202611260307` validou os registros no banco descartável. |
| F2-06 | Parcial | Confirmação de MFA com prazo de 5 minutos protege exportação de CPF completo, gestão de operadores e de funcionários, aprovação de antecipação, destino de recebimento e mudanças de crédito. Também protege baixa por perda, pagamento manual de mensalidade, taxas, conciliação e baixas manuais de entrada, parcela e acordo. Minha conta protege a troca de senha e e-mail de quem tem fator cadastrado e a remoção de fator. O aceite pelo app do cliente exige novo código após 15 minutos (D3). Pendências: homologar o Auth nativo e cobrir os fluxos dos módulos futuros de troca de Pix pela loja e de integrações. |
| F2-07 / D2 | Feito localmente | Migration `202611260311` exige duas etapas para responsáveis diretos e administradores de filiais vinculadas. Funcionários comuns mantêm adesão opcional. A ativação usa o Auth nativo antes do painel. Os testes SQL e Node cobriram os dois tipos de responsabilidade e o acesso autorizado de funcionário. Fixtures de navegador passaram na checagem de sintaxe. Falta verificar o fluxo com Auth real em homologação. |
| F2-08 | Feito localmente | Migration `202611260308` soma erros de códigos do cliente, bloqueia por 24 horas no 15º erro e dispara aviso ao contato cadastrado uma vez. SQL descartável confirmou o bloqueio entre códigos e o fim da janela. Teste de rota verificou que avisos posteriores não são enviados. |
| F2-09 | Feito localmente | A rota pública de Pix rejeita JSON acima de 4 KiB antes de processar o pagamento. |
| F2-10 | Feito localmente | A migration `202611260309` confere vínculo, versão e quantidade de anexos antes do Storage. O QR aplica o próprio limite antes de ler o arquivo. O banco revalida sob bloqueio de linha ao registrar anexos simultâneos. A migration `202611260310` reserva a geração do PDF entre os canais de aceite. Testes descartáveis confirmaram limites, reuso do aceite, recuperação após vencimento da reserva e preservação da evidência. |
| F2-11 | Política em observação implementada | A build local em modo de produção enviou HSTS e uma política de conteúdo em observação com nonce por documento. O Chromium abriu sete páginas de login, recuperação e painéis sem violações após a correção das três páginas pré-geradas. Consulta HTTPS pública aos três hosts ainda mostrou respostas sem HSTS. O período de uma semana em homologação está pendente. |
| F2-12 | Feito localmente | `/pagar`, `/ficha` e `/cliente/link` devolvem `private, no-store`, `no-referrer` e `noindex`. |
| F2-13 | Feito localmente | Retirado o perfil administrativo padrão dos painéis e ações. Testes verificam que operador sem papel válido perde acesso e que baixa manual recusa o pedido antes de preparar a cobrança. |
| F2-14 | Feito localmente | Teste do Pino conferiu a remoção de dados pessoais, tokens e detalhes de erro em objetos aninhados. |
| F2-15 | Feito localmente | Cadastro público usa resposta genérica para documento existente. Links de demonstração usam somente `DEMO_LINK_SECRET`. Links emitidos com a chave anterior precisam ser gerados novamente. |
| F2-16 | Conferência pública registrada | [Configuração de borda](../security/configuracao-borda.md) documenta os cabeçalhos observados e os pontos que ainda exigem acesso administrativo a Cloudflare, Traefik, GoTrue ou PostgREST. |
| F2-17 | Feito localmente | O formulário informa a câmera, a rota registra essa origem ou uma origem desconhecida e o analista vê a indicação na evidência. Teste de rota confirma câmera declarada, foto enviada e origem desconhecida sem alterar o parecer. |
| F2-18 | Pendente | A verificação de acesso desta fase foi feita com testes defensivos, dados sintéticos e banco descartável. O relatório externo previsto para antes da abertura da API e dos apps segue pendente. |

Validação parcial da Fase 2: lint, tipos, build e 1.187/1.187 testes Node. O Postgres descartável aplicou 291 migrations e executou 97/97 arquivos SQL, incluindo comissões, exportações, MFA, limite de códigos e anexos. O smoke local no Chromium usou dados fictícios.

Decisões confirmadas pelo usuário nesta retomada:

- D3 implementada com a migration `202611260312`. Sessão com mais de 15 minutos precisa de novo código antes de assinar pelo app. A tela volta ao contrato após a confirmação. SQL bloqueou a sessão vencida, confirmou que o código gera sessão apta e preservou aceite já registrado. Teste da rota confirmou que a exigência vem antes do PDF e de qualquer cobrança.
- D4 mantém decisão humana acima do limite por CPF com justificativa obrigatória e impede aprovação automática acima do limite. Implementada em F3-01.
- D9 adota Turnstile na ficha pública e no login do cliente. A [homologação](../release/homologacao.md) descreve a configuração do widget.

Validação desta retomada da Fase 2: Postgres descartável aplicou 294 migrations e executou 99/99 arquivos SQL. O teste de confirmação recente recusa credencial antiga nas quatro RPCs de operador. Testes positivos de antecipação, alteração do destino e função de equipe passaram com fator verificado.

Validação da gestão de equipes e do teto de carteira: 297 migrations, 100/100 arquivos SQL, lint, tipos e 1.198/1.198 testes Node.

Validação da rodada até a migration `202611260318`: 299 migrations e 102/102 testes SQL em Postgres descartável, 1.204/1.204 testes Node, lint, tipos e build de produção local. O teste no Edge a 390 px abriu 161 páginas estáticas de prévia dos quatro painéis sem falha. A TV e os links de demonstração assinados ficaram fora por dependerem de pareamento ou sessão. O login de reconfirmação respondeu localmente e mostrou somente a opção de código para voltar ao contrato. Turnstile e Auth reais seguem pendentes em homologação.

F2-06, taxas e condições: a migration `202611260319` exige confirmação recente para taxas por frequência, tarifas gerais e por loja, juros e multa, desconto de acordo e limite de parcelas. O teste das ações passou em 10/10 casos e o Postgres descartável confirmou a proteção de oito RPCs, incluindo duas chamadas antigas.

F2-06, conciliação: a migration `202611260320` exige confirmação recente para reprocessar avisos, vincular pagamentos e antecipações, registrar tratamento externo ou reabrir conferência. As ações barram a sessão vencida antes da consulta ou gravação no Asaas. O teste SQL confirmou a proteção nas RPCs e conferiu o registro e a reabertura com código válido. A consulta de cobrança que apenas mostra o resultado continua disponível ao financeiro.

F2-06, baixas manuais: a migration `202611260321` registra na reserva quem confirmou o código, a data e o valor. A ação pede confirmação antes de cancelar qualquer cobrança. A baixa só usa a reserva do mesmo operador, para o mesmo objeto e valores, depois da etapa de cancelamento. O teste SQL cobriu código antigo, tentativa por outro operador, valor diferente e conclusão após a autorização, mesmo se o código vencer durante a operação. O teste Node confirmou que cancelamentos não começam quando o banco recusa a autorização. A [homologação](../release/homologacao.md) registra a troca da RPC interna no deploy.

F2-06, Minha conta: a troca de e-mail e senha exige confirmação recente quando há fator ativo. A remoção é conferida no servidor e a conta com MFA obrigatório precisa manter um método ativo pelo painel. A troca de senha aceita o código de reautenticação quando solicitado pelo Auth. A janela nativa sem fator é de 24 horas. A confirmação de e-mail nas contas sem fator depende da configuração do Auth. Testes locais cobriram essas ações, convite e primeiro acesso. A [homologação](../release/homologacao.md) registra as condições dos endpoints nativos que precisam ser conferidas.

Validação desta rodada: lint, tipos e build de produção local passaram, junto com 1.224/1.224 testes Node e 105/105 arquivos SQL em Postgres descartável após 302 migrations.

### Fase 3 — Risco de crédito e controles do dono

| Tarefa | Estado | Evidência |
| --- | --- | --- |
| F3-01 / D4 | Feito localmente | Migration `202611260314` calcula o principal em aberto nas lojas e reserva aprovações válidas. Decisões para o mesmo CPF são serializadas no banco. Os dois formulários mostram limite, saldo em aberto e esta compra. A aprovação acima do limite exige justificativa registrada. SQL sintético com duas lojas confirmou exposição de R$ 70,00, recusa da automação e aprovação humana auditada. Lint, tipos e 1.196/1.196 testes Node passaram. |
| F3-02 | Feito localmente | Migration `202611260315` adiciona teto opcional por loja. A fila e os formulários de decisão mostram o alerta. Acima do teto, a solicitação fica para análise humana. Só administrador com código recente pode alterar o valor, com auditoria. Teste SQL confirmou recusa da aprovação automática, decisão humana e saldo computado na própria loja. |
| F3-03 | Parcial | Migrations `202611260335` a `202611260337` aplicam o limite configurável a antecipações, baixas por perda e mensalidades ou adesões pagas manualmente. O limite nasce vazio. Acima do limite, o primeiro aval registra a solicitação e o segundo exige outro operador autorizado, dados idênticos e código recente. O financeiro vê as pendências no painel, e a auditoria registra os dois atores. A conta de recebimento fica protegida enquanto a antecipação com segundo aval estiver na fila ou em processamento. Uma tentativa após falha com novo destino exige novos avais. Testado em Postgres descartável. Faltam a baixa manual de parcelas e entrada, as mudanças de taxa e a configuração de aprovação automática. |

Validação intermediária da Fase 1: 279 migrations e 86/86 arquivos SQL em Postgres descartável. A tela de comissões foi conferida no Chromium local em 1365 e 390 px com dados de prévia. As validações do Asaas foram simuladas até esta etapa.

### Fase 15 — Prioridades da segunda auditoria

Retomada em `fullfocussdev/implementacao-auditoria-20261125`, HEAD inicial `13ab1341`, com os cinco documentos de planejamento ainda fora do Git. O commit `4d37280` registra o material original, e `281771e` registra o prompt específico dos contratos.

| Tarefa | Estado | Evidência |
| --- | --- | --- |
| F15-09 | Feito localmente, remediação histórica pendente | Migration `202611260322` guarda na venda os encargos comprovados pelo corpo e hash do contrato aceito. Pix, quitação, renegociação, baixa manual, boletos, notificações e telas usam os valores da venda. Contrato histórico com texto não reconhecido conserva o principal e exige conferência dos encargos. O teste SQL reproduziu a ausência da taxa por venda e verificou, após a mudança, a taxa original e o valor da reserva Pix. Os testes Node conferiram a taxa enviada ao Asaas com dados sintéticos. Cobranças previamente emitidas e valores pagos seguem para a medição e decisão D20. |
| F15-15 / D22 | Horário feito localmente. Dias bloqueados por D22 | Migration `202611260323` exige horário de Brasília, de 8h inclusive a 20h exclusive, antes de reservar cobranças e lembretes de contrato. SQL confirmou os quatro limites e a ausência de reserva fora da janela. Domingos e feriados aguardam a D22. |
| F15-35 | Feito localmente | Página original em `/crediario-digital` para óticas, oficinas e lojas de pneus. A cópia e o gerador antigos saíram do projeto. Os dois endereços antigos retornaram 308 para a nova página, que retornou 200. O Edge local exibiu a página em 1.365 e 390 px, com logo carregado, sem rolagem horizontal ou exceção de JavaScript. |
| F15-14 | Feito no cadastro, homologação pendente | Compara a chave de documento ao CPF ou CNPJ do cadastro aprovado. CPF para MEI cadastrado como PJ exige conferência do CCMEI pelo operador. Para e-mail, telefone ou chave aleatória, o Asaas precisa retornar o documento completo do titular e ele deve coincidir com o cadastro. Chave de terceiros, documento mascarado ou falha de consulta mantêm o destino pendente. Três testes com dados sintéticos. A troca de destino pela loja segue em F4-04 e a medição dos cadastros antigos, em D20. |
| F15-01 | Pendente | Estornos e chargebacks seguem para revisão. A reabertura auditada exige a aprovação dupla F3-03 e o tratamento de estorno parcial sem alterar os pagamentos históricos. |
| F15-02 | Feito localmente | Migration `202611260333` e processamento do Asaas registram contestação em disputa e disputa ganha aguardando repasse na Conciliação e em Movimentações. O teste reproduziu o descarte como `observed` e a rejeição pela RPC. Depois, 38 testes Node, o teste SQL de conciliação, lint e tipos passaram. Nenhum desses avisos liquida ou reabre a parcela. A homologação deve conferir as duas inscrições no webhook do Asaas. |
| F15-03 | Parcial, cobrança avulsa feita localmente | Migration `202611260325` reserva a parcela e bloqueia novas cobranças durante a operação. Só o servidor registra a confirmação do Asaas, e o financeiro que reservou conclui. SQL descartável rejeitou cancelamento sem confirmação ou com cobrança diferente e confirmou que a parcela vizinha ficou aberta. O teste Node cobre a falta de confirmação do Asaas. Parcelas com Pix Automático ativo, acordo, quitação, lote ou comprovante pendente ficam para conferência. Falta concluir cancelamento individual de débito automático e homologar no Asaas. |
| F15-04 | Já resolvido e revalidado | A migration `202611220241` aplica o bloqueio na atualização de `sales`. Em `sale-cancellation-asaas-guard.sql`, a RPC chamada diretamente como financeiro recusou uma venda com cobrança ativa e preservou as parcelas. A mesma RPC concluiu o cancelamento depois de simular a confirmação do encerramento. |
| F15-07 | Proteção implementada, autorização variável pendente | O campo `value` do Asaas determina um valor fixo. A entrada conserva a alternativa de Pix comum quando as parcelas são diferentes. O teste de arredondamento comprovou que o sistema preserva uma entrada já emitida e evita criar uma autorização incompatível. O fluxo de valor variável depende de consentimento específico. [Referência do Asaas](https://docs.asaas.com/reference/criar-uma-autorizacao-pix-automatico) |
| F15-08 | Feito localmente | O Pix Automático usa o mesmo calendário de feriados da cobrança e mantém a janela de 3 a 10 dias úteis. Testes simulam um feriado na sexta-feira e a indisponibilidade do calendário. Ambos conferem quando a emissão deve ser adiada. [Implementação do Pix Automático no Asaas](https://docs.asaas.com/docs/pix-automatico-implementacao) |
| F15-11 | Feito localmente | Nove rotas validam a capacidade antes de ler dados. Financeiro e administrador exportam relatórios financeiros e cartas. Auditoria, cadastro de lojas e LGPD ficam com o administrador. A interface aplica as mesmas regras. A migration `202611260370` protege o registro de exportação, o modo de exportação da RPC de antecipações e o JSON de LGPD. Os testes Node reproduziram nove acessos indevidos com dados fictícios. Controles e regressões passaram em 46 testes Node, três arquivos SQL e lint dos arquivos alterados. O perfil auditor segue em F3-05. |
| F15-12 | Feito localmente | A migration `202611260371` contabiliza visitas por lista fechada de canais, com limite de 30 por origem por hora entre todas as lojas. Códigos personalizados conservam a origem na ficha enviada e aparecem agrupados nas visitas. O navegador passa pelo domínio público do Supabase. O banco usa o cabeçalho do Cloudflare e guarda só o identificador com chave privada. Após reproduzir a falha, o SQL confirmou o limite e o agrupamento. Lint e 23 testes Node focados passaram. A origem informada pela borda real precisa ser conferida na homologação. |
| F15-13 | Premissa do plano corrigida | `case_followup_aftersales` e `case_followup_history` também atendem o app do cliente por token em Compras e Pós-venda. O teste SQL `case-followup.sql` valida o acesso do titular e recusa o acesso indevido. A permissão do PostgREST foi preservada. |
| F15-16 | Textos padrão corrigidos, integração pendente | A segunda etapa e as seguintes de e-mail e WhatsApp indicam Atendimento no app. Os textos personalizados precisam ser conferidos na homologação. O webhook que transforma respostas do WhatsApp em atendimento continua pendente. |
| F15-18 | Feito nos textos padrão | A terceira etapa em diante informa a data e o valor atualizado sem anunciar um último aviso. O teste reproduziu a mensagem anterior e validou os textos e os rótulos do painel. |
| F15-19 | Feito localmente | Lembretes, confirmações de pagamento e boas-vindas completam os campos essenciais omitidos em modelos antigos ou novos. Valores, protocolos e links vêm da própria operação. A prévia e o teste do editor usam a mesma regra. Os dois canais foram testados com dados fictícios. |
| F15-20 | Feito com sessão ativa | Aviso de antecipação enviada identifica a unidade e abre uma janela para o extrato dessa unidade. O servidor confirma acesso e permissão financeira antes de atualizar a seleção. Testes simulam matriz ativa, filial autorizada, permissão revogada, janela existente e entrega Web Push. A entrega ao dispositivo segue para homologação. Com sessão expirada, o link abre a tela de entrada e o destino ainda não é retomado automaticamente. |
| F15-24 | Feito localmente | A tela de tarifas usa R$ 129,00 como padrão da mensalidade no formulário, na prévia e em Restaurar padrão. A taxa de adesão continua em R$ 99,90. O teste reproduziu o padrão antigo e conferiu a preservação da mensalidade já cadastrada. Restaurar padrão preenche o formulário, que só é gravado após Salvar. |
| F15-25 | Feito localmente | A migration `202611260338` limita a reutilização a 90 dias e reduz configurações legadas acima do teto. Mantém o histórico e a opção de consulta nova. A mesa de análise mostra a data original do laudo. O teste SQL confirmou 89 dias, recusou 91 e verificou que o valor 0 desliga o reaproveitamento. |
| F15-26 | Feito localmente | O editor mostra a diferença da versão em uso e carrega históricos para revisão antes de salvar. A migration `202611260339` impede publicar sem total a pagar, parcelas, vencimentos, multa, juros, CET anual, razão social e documento da credora. O teste SQL recusa cada campo ausente e confirma a criação de nova versão com auditoria, preservando o texto anterior. |
| F15-28 | Já resolvido e revalidado | As restrições existentes de `platform_settings` são aplicadas pela RPC: teto de 0 a 10.000.000 centavos e mínimo de 1 a 100 parcelas. O teste com um administrador e código recente tentou ultrapassar os quatro limites e confirmou que o banco preserva a configuração. |
| F15-31 | Feito localmente | Primeiros passos começa pela conta de recebimento da unidade ativa e informa a verificação em duas etapas. Os atalhos para compartilhar a ficha e configurar a equipe são opcionais. O teste do Balcão executou a página com filial fictícia, conferiu a conta da unidade, a ordem dos passos, o total e a ausência dessa consulta no perfil de funcionário. Lint e 13 testes Node passaram. |
| F15-33 | Feito localmente | O aviso de convite vencido oferece recuperação pelo e-mail que recebeu o convite. Caso o acesso ainda não esteja liberado, orienta procurar a CredMaisPay. Usa a recuperação já existente do Supabase. |
| F15-34 | Feito localmente | O convite explica que o mesmo login abre as unidades vinculadas. A comunicação de recusa aguarda a resposta do provedor na rotina após o retorno da decisão. Um teste confirma a chave de idempotência por cadastro e o registro de falha somente com o identificador interno. |
| F15-42 | Feito localmente | A mesa de análise mostra o histórico de verificações ao perfil com capacidade de crédito, incluindo resultados anteriores, tentativas e indisponibilidades. O teste mantém a divergência anterior visível depois de uma comparação compatível. |
| F15-43 | Feito localmente | Falhas de configuração, rede ou resposta inválida do worker preservam o orçamento de tentativas. A migration `202611260350` separa tentativas consumidas e indisponibilidades, com geração monotônica para rejeitar respostas de reservas antigas. O fixture `identity-ocr` confirma reabertura na última tentativa e impede a liberação atrasada de uma reserva antiga. |
| F15-44 | Feito por documentação | O contrato do serviço descreve o HTTP 504 para OCR fora do prazo. O app já trata o estado como tempo esgotado e não usa texto parcial. O teste Node confirma o comportamento. |
| F15-45 | Feito localmente | O worker registra e o operador vê a versão dos limiares. A interface distingue divergência da comparação e sinal auxiliar de foto ou tela. Passaram 48 testes Node focados, 11 testes Python e o fixture SQL de identidade. Calibração e prova de vida em celular permanecem na homologação. |

Validação desta retomada (F15-02, F15-16, F15-18 e F16-08). Lint, tipos e build local passaram. A suíte Node passou em 1.245/1.245 e a suíte SQL em 115/115 após 315 migrations no Postgres descartável. Os provedores foram simulados. Nenhuma mudança aplicada à produção.

Validação da aprovação dupla e dos ajustes do Pix Automático. Lint, tipos e build local passaram. A suíte Node passou em 1.249/1.249 e a suíte SQL em 118/118 após 318 migrations no Postgres descartável. As telas de configuração, repasses e aprovações responderam no Edge em 1.365 e 390 px, sem rolagem horizontal ou erro de JavaScript. Os testes usaram dados fictícios e provedores simulados.

Validação mensalidade, mensagens e consultas. Lint, tipos, build e 1.252/1.252 testes Node passaram. A suíte SQL passou em 119/119 após 319 migrations no Postgres descartável, incluindo o teste dos limites de aprovação automática. Nenhuma chamada de envio foi feita a um cliente real.

Validação da rodada até a migration `202611260339`. Lint, tipos, build e 1.259/1.259 testes Node passaram. O Postgres descartável aplicou 320 migrations e passou em 120/120 arquivos SQL. Em 1.365 e 390 px no Edge, foram conferidos tarifas, editor de contratos, consultas, mensagens, página de abertura de antecipação e convite vencido. O navegador confirmou o valor restaurado e a revisão com dados fictícios. O envio de avisos, a biometria em dispositivo real e o Asaas continuam pendentes de homologação. Nenhuma mudança aplicada à produção.

### Fase 16 — Credenciamento e aceite das lojas

| Tarefa | Estado | Evidência |
| --- | --- | --- |
| Documentos | 13 arquivos versionados no Git | [Índice](../contratos/lojas/00-README.md) e [arquivo do modelo anterior](../contratos/arquivo-modelo-antigo/README.md). O índice liga cada grupo de variáveis à fonte existente ou à tarefa que ainda precisa prover o valor. A decisão D16 condiciona o uso real. |
| F16-01 | Estrutura e RLS feitas localmente | Migration `202611260324` cria piloto por unidade desativado por padrão, versões publicadas imutáveis, hashes calculados pelo banco e evidências de aceite vinculadas à versão exata. O teste SQL negou a leitura de outra unidade e a gravação direta pelo navegador. O piloto ainda não tem unidade habilitada, publicação ou RPC de aceite. |
| F16-02 / F16-13 | Renderização e coerência feitas localmente | Três testes conferem o manifesto dos 13 arquivos, as variáveis reconhecidas, a ausência de valores comerciais fixos fora do anexo e a estabilidade do SHA-256 sobre o texto renderizado. Falta ligar o renderizador às fontes do banco e à tela de publicação. |
| F16-03 | Fluxo local de proposta, revisão e publicação | Migrations `202611260326` e `202611260331`, em Configurações › Contratos da loja. Guarda os 12 textos propostos, compara a versão anterior, valida a vigência e exige código recente e um segundo administrador. A publicação exige os textos renderizados e os poderes conferidos para todas as unidades ativas do piloto. Ela cria a oferta de cada unidade na mesma transação. A liberação dos dados reais ainda depende de F16-02, F16-12 e D16. A aprovação dupla das outras rotinas financeiras segue em F3-03. |
| F16-04 | Parcial | Migration `202611260327` isola a versão, o texto apresentado, o Anexo I, a unidade e o representante. A tela em Minha conta › Contratos da loja usa códigos separados no WhatsApp e no e-mail, com validade, limite de tentativas e auditoria. Falta preparar o texto e o Anexo I por unidade a partir das regras reais e incorporar o aceite ao cadastro inicial. |
| F16-05 | Upload privado e conferência feitos localmente | Migration `202611260330` exige prova aprovada da mesma unidade e representante para preparar a oferta. A loja envia contrato social, procuração ou CCMEI em bucket privado. Na ficha da loja, abrir o documento gera evento de auditoria e precede a aprovação ou recusa com confirmação recente por código. |
| F16-06 | Parcial | A filial usa o tipo de documento de adesão. Falta emitir o termo e o Anexo I da filial após a preparação dos dados e consolidar os aceites na visão da Matriz. |
| F16-07 | Parcial | Migration `202611260328` exige a versão vigente para novos envios das unidades do piloto. Solicitação que já estava em análise pode seguir. A data de uma publicação posterior precisa respeitar antecedência de 30 dias. Falta o envio do aviso aos contatos e tratar o pedido de encerramento. |
| F16-08 | Cópia original e envio implementados localmente | A migration `202611260334` enfileira novos aceites na mesma transação, para o e-mail verificado. A rotina salva os primeiros bytes com hash calculado pelo banco e usa a mesma cópia no download e no anexo. Os testes confirmaram o isolamento, o hash, a cópia original em tentativas repetidas e a interrupção do reenvio após a janela. Aceites anteriores continuam com download a partir do texto registrado. Homologação da entrega no Resend pendente. |
| F16-09 e F16-10 | Pendentes | Termo versionado no primeiro acesso da equipe e dos operadores, e encerramento eletrônico com prazo de consulta. |
| F16-11 | Parcial | Eventos registram publicação, aceite, conferência de poderes e acesso ao PDF. Auditoria de encerramento e relatório exportável pendentes. |
| F16-12 | Pendente | Ligar prazos e regras do Anexo I às operações reais. As fontes existentes e os campos sem regra própria estão no índice dos contratos. |
| F16-14 | Parcial | `PRODUCT.md`, guia da loja e índice dos documentos descrevem o fluxo local. Atualizar as instruções de encerramento quando a operação estiver pronta. |

Validação até a estrutura de credenciamento: lint, tipos, build de produção local e 1.229/1.229 testes Node. O Postgres descartável aplicou 305 migrations e passou em 108/108 arquivos SQL. O merge `234547c7` já incorpora a versão histórica `35b74bf` e as migrations 267–269 preservam a Central de Suporte na 264. Esta retomada usou o repositório e o histórico fornecido na conversa. O caminho da cópia integral do histórico não está disponível.

Validação da rodada até a migration `202611260325`: lint, tipos e build local passaram, junto com 1.233/1.233 testes Node. O Postgres descartável aplicou 306 migrations e passou em 109/109 arquivos SQL. A consulta de titularidade e o cancelamento do Asaas foram simulados nos testes.

Antes de habilitar o credenciamento em ambiente real, concluir as tarefas acima, confirmar a D16, conferir os [dados da credora e das unidades](../contratos/lojas/00-README.md#dados-que-o-operador-precisa-conferir-para-publicar) e homologar o aceite nos dois canais. As migrations desta retomada foram aplicadas apenas no Postgres descartável local. Nenhum deploy foi feito nesta retomada.

A etapa de preparação que ainda falta em F16-02 deve conferir que os textos da proposta correspondem ao pacote versionado e que o Anexo I de cada unidade usa as regras vigentes. A versão e as ofertas ficam vinculadas na mesma transação após essa conferência.

Validação da rodada até `202611260331`: lint, tipos, build, 1.238/1.238 testes Node e 113/113 arquivos SQL após 312 migrations no Postgres descartável. As telas do operador e da loja abriram no Edge em 1.365 e 390 px, sem rolagem horizontal nem exceção de JavaScript. O pacote standalone contém os 13 arquivos Markdown. As duas entregas de código foram testadas com provedores simulados. A revisão independente confirmou e cobriu os ajustes de cancelamento de rascunho, escopo do PDF pela aba e prontidão de todas as unidades antes da publicação.

### Comissão no preço ao cliente

O simulador interno da loja permite comparar quem assume a comissão. Ela é calculada uma vez sobre o preço original. Para R$ 1.000 a 5%, a opção da loja mantém o preço de R$ 1.000 e estima R$ 950 de antecipação. A opção de incluir no preço mostra R$ 1.050 ao cliente e R$ 1.000 de antecipação. Os valores são anteriores aos juros do crediário. A loja confirma a escolha na ficha de venda.

O uso real depende da D16 e das condições contratuais da credora. Referências [CDC, arts. 52 e 54-B](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm), [Lei 13.455/2017](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2017/lei/l13455.htm), [Resolução CMN 4.935](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=4935&tipo=RESOLU%C3%87%C3%83O+CMN) e [Resolução CMN 4.881](https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?numero=4881&tipo=Resolu%C3%A7%C3%A3o+CMN).

Validação local: lint, tipos, build e 1.239/1.239 testes Node. O Edge conferiu as duas opções a 1.365 e 390 px, sem rolagem horizontal, e confirmou que o link para nova solicitação continua com os dados da simulação atual.

A migration `202611260332` e a ficha de venda implementam a escolha para unidades habilitadas. O padrão é a loja assumir a comissão. Ao incluí-la, o banco guarda o preço à vista, a taxa aplicada e o preço a prazo antes dos juros. A aprovação preserva esse preço, e a entrada precisa ser menor que o preço à vista. O resumo de aceite no link e no app do cliente mostra os dois preços e a comissão. O CET considera o preço à vista e inclui a diferença cobrada. A antecipação usa a comissão registrada, mesmo após uma mudança de taxa. O recurso começa desabilitado em cada unidade e aguarda D16 para uso real.

Validação da ficha e da migration `202611260332`. Lint, tipos e build local passaram. Foram 1.240/1.240 testes Node e 114/114 arquivos SQL após 313 migrations no Postgres descartável. O Edge conferiu os dois valores na ficha em 1.365 e 390 px, sem rolagem horizontal. O banco confirmou a comissão original com uma alteração posterior de taxa, o preço nos dois canais de aceite e a antecipação registrada após o aceite. O teste usou dados fictícios e não movimentou dinheiro.
