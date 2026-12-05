# Backend e deploy — definição oficial

Versão 1.0 (27/11/2026). Este documento define como o backend do CredMaisPay Boletos é organizado e como uma mudança sai do código e chega à produção. Ele vale para pessoas e para agentes (Codex, Claude). Detalhes operacionais continuam nos documentos citados; quando houver conflito, este documento e o `AGENTS.md` prevalecem, e a divergência deve ser corrigida no outro arquivo.

---

## Parte 1 — Backend

### 1.1 Componentes

```
Navegador / app Android (TWA) / sistema da loja (API v1)
        │ HTTPS
        ▼
Cloudflare (DNS, TLS, WAF, Turnstile)  ── só aceita tráfego vindo dele ──►  Traefik (VPS, middleware cloudflare-only)
        │
        ▼
Contêiner do app Next.js 16 (recurso `vdyr7lx96nydsyuou9mep4tl` no Coolify)
  ├─ src/proxy.ts ............ host → painel, Origin nas escritas, CSP com nonce, unidade ativa (x-active-store)
  ├─ Server Components ....... leitura com a sessão do usuário (RLS)
  ├─ Server Actions .......... escrita dos painéis (zod + papel + RPC)
  ├─ Route handlers .......... links públicos por token, arquivos, webhooks, cron, API v1
  └─ src/lib/<domínio> ....... integrações e regras de apresentação
        │                         │
        ▼                         ▼
Supabase auto-hospedado          Serviços externos
  ├─ Postgres (RLS, RPCs)          ├─ Asaas (boleto, Pix, Pix Automático, transferências, webhooks)
  ├─ GoTrue (login, MFA, hook SMS) ├─ Evolution API (WhatsApp, entrada de respostas)
  ├─ PostgREST                     ├─ Resend (e-mail)
  ├─ Storage (buckets privados)    ├─ OpenAI / Anthropic (parecer e leitura de extratos)
  └─ Realtime                      ├─ ecredpro (bureau)
                                   └─ Web Push
Worker de visão (services/vision, rede interna, OCR e comparação facial)
cron do host (deploy/cron.sh, a cada minuto) ──► POST /api/cron/* com CRON_SECRET
backup diário (deploy/backup.sh) ──► cópia externa (deploy/backup-offsite.py)
```

### 1.2 Onde cada coisa fica (regra de decisão)

| Se a mudança é… | Ela fica em… | Regras |
| --- | --- | --- |
| Regra de dinheiro, estado de venda, parcela, antecipação, limite, permissão de gravação | **Função SQL** (`security definer`, `search_path = ''`) chamada por RPC | Confere quem chama (`auth.uid()`, `private.operator_can`, `private.current_store_id()`, `private.recent_mfa`) **dentro** da função. Uma única definição da regra; o TS não recalcula |
| Leitura de tela | Server Component com o cliente da sessão | RLS decide o que aparece. Listas paginadas e agregadas no banco; nunca contar em JS sobre lista cortada |
| Escrita a partir de um painel | Server Action em `src/app/actions/<domínio>.ts` | `zod` na entrada, papel/capacidade (`requireRole`, `storeCan`, `operatorCan`), reconfirmação por código quando a ação está na lista do plano (§4.1), depois a RPC. Nunca confiar em UUID ou `store_id` do navegador |
| Link público (cliente, ficha, identidade, envio pelo celular) | Route handler com token | Token de 256 bits, guardado como hash, com validade e uso único; limite por origem; `readBoundedJson`; cabeçalhos `no-store` e `no-referrer` |
| Efeito em serviço externo (cobrar, transferir, enviar mensagem) | `src/lib/<integração>` seguindo o padrão **reservar → chamar → registrar** (§1.4) | Nunca chamar o provedor sem reserva no banco e chave de idempotência |
| Trabalho em lote ou recorrente | Rota `src/app/api/cron/<rotina>` + fila no banco | Padrão de rotina (§1.3) |
| Evento recebido de fora (Asaas, Evolution) | `src/app/api/webhooks/<provedor>` | Autenticar, gravar o evento bruto com deduplicação, responder rápido; o processamento vai para a fila (`/api/cron/asaas-webhooks`) |
| Integração de sistema da loja | `/api/v1/*` | Chave de API por unidade (hash), escopos, limite, `Idempotency-Key`, erros `problem+json`, especificação OpenAPI gerada dos esquemas `zod` |
| Uso da chave secreta do Supabase | Somente no servidor, **depois** de provar o acesso com a sessão ou o token | Nunca em `NEXT_PUBLIC_*` |
| Tabela nova | Migration nova + RLS + teste em `tests/db/` | Política de acesso obrigatória; dados por unidade usam `(select private.current_store_id())` |

### 1.3 Padrão de rotina (cron)

1. `deploy/cron.sh` chama cada rotina a cada minuto, com **uma trava por rotina** (`flock` em `/opt/crediario-boletos/cron-locks`) e limite de 210 s por chamada. Rotinas lentas não atrasam as críticas.
2. A rota confere `CRON_SECRET` em tempo constante.
3. A rotina **reserva** itens com `for update skip locked` (ou RPC `claim_*`) em lote pequeno e fixo.
4. Cada item é processado de forma idempotente; falha de um item não interrompe os outros.
5. Ao terminar, grava **heartbeat** com contagens (processados, falhas, pendentes) via `record_heartbeat`; falha de qualquer sub-rotina aparece pelo nome.
6. Mensagens a pessoas só saem na janela permitida (segunda a sábado, 8h às 20h de Brasília, conforme D22).
7. `/api/cron/saude` (a cada 10 min) confere heartbeats, backup e fila do webhook e alerta.

Rotinas atuais: `notificacoes`, `resumos`, `importacoes`, `webhooks-lojas`, `analise-ia`, `bureau`, `repasses`, `boletos`, `asaas-webhooks`, `pix-automatico` (hora em hora), `retencao` e `saude` (a cada 10 min). Toda rotina nova entra em `deploy/cron.sh` **e** na lista do monitor.

### 1.4 Padrão de efeito externo (reservar → chamar → registrar)

1. **Reservar** no banco a operação com uma chave estável (`claim_asaas_operation` é o modelo): trava por referência, hash do pedido, geração.
2. **Chamar** o provedor com essa chave de idempotência e tempo limite curto; leitura com nova tentativa e tratamento de 429.
3. **Registrar** o resultado na mesma operação.
4. Resposta ambígua (timeout, 5xx depois do envio) vira `uncertain`: nunca repetir às cegas. A rotina consulta o provedor pela referência; sem resultado depois do prazo, a operação vai para a **Conciliação**, onde o financeiro resolve com ação auditada.
5. Substituir uma cobrança só depois de o provedor confirmar o cancelamento da anterior.

### 1.5 Dados

- Dinheiro em centavos (`bigint`/`integer`), percentuais em basis points, datas de negócio em `America/Sao_Paulo`.
- Contratos aceitos são imutáveis (texto, versão, hash, evidências). Condições que valem para o contrato (taxa, multa, juros) ficam gravadas na venda no aceite.
- Arquivos em buckets privados; leitura só pela rota autorizada, com URL assinada de 60 a 120 s e auditoria.
- Toda exportação grava auditoria; CPF mascarado por padrão.
- Retenção por política aprovada; tabelas que só crescem têm partição ou purga (plano F9-04).

### 1.6 Ambientes

| Ambiente | Onde | Para quê | Dados | Provedores |
| --- | --- | --- | --- | --- |
| Local | Computador do desenvolvedor | Código, lint, tipos, testes Node, prévia sem Supabase | Fictícios (modo prévia) | Nenhum |
| Testes SQL | Postgres descartável local (`scripts/run-sql-tests-local.mjs`) | Migrations e RLS | Sintéticos, apagados ao fim | Nenhum |
| Homologação | VPS, projeto `crediario_staging`, host `staging.sejacredmais.com` (`docs/release/homologacao.md`) | Validar o release completo antes da produção | Sintéticos | Asaas **sandbox**; e-mail, WhatsApp e push só para destinos de teste |
| Produção | VPS, projeto `crediario`, hosts `adminboletos`, `crediario` e `api.sejacredmais.com` | Operação real | Reais | Asaas produção e demais |

Produção: o Coolify gerencia o app `vdyr7lx96nydsyuou9mep4tl` e o Supabase `g4qjjcw8brfjf5sfinmjmzzq` no projeto Crediario. Os Supabases CredMaisApp (`whdupw3olnskc67lef4roqca`) e CredMaisPay (`p021zeuy6cqc1hksatpmau9x`) também são recursos Coolify, cada um em seu projeto. Os dados continuam nos bind mounts originais; os arquivos Compose e ambientes privados ficam em `/opt/coolify-migration/`. Homologação permanece no Easypanel `crediario_staging`. O Traefik do Easypanel continua como entrada pública compartilhada nas portas 80/443; não interrompa o proxy global nem os serviços auxiliares usados por outros projetos.

Cron, backup, migrations e ativação de releases identificam os recursos de produção pelos UUIDs e labels do Coolify. A ativação agenda o deploy do app pelo serviço do Coolify. O registro e o backup do Supabase incluem tanto as configurações originais quanto o Compose e arquivos de ambiente Coolify, necessários para recuperação.

---

## Parte 2 — Fluxo de código até a produção

### 2.1 Ramos

- **`main` é a verdade.** Todo release sai de um commit de `main`, marcado com a tag `release-<sha curto>`. Nunca publicar a partir de ramo de trabalho.
- Cada tarefa (ou grupo pequeno da mesma área) em um ramo `feat/<id>-<assunto>` ou `fix/<id>-<assunto>` criado a partir de `main`.
- Integração em `main` só depois do **portão local** (§2.2) passar e de uma revisão do diff por uma pessoa ou por um agente revisor independente, obrigatória para mudanças de dinheiro, permissão, isolamento entre unidades ou banco.
- **Correção urgente (hotfix):** ramo a partir da tag do release em produção; depois de publicado, integrar em `main` no mesmo dia.
- Ramos paralelos (`ao/*`, worktrees) são integrados em `main` antes do próximo release; não acumulam.
- Em 27/11/2026, o ramo de implementação está contido em `origin/main`. A publicação `release-3e77a9e8e4a7` tem tag no mesmo commit que roda em produção e staging. A correção histórica do convite foi revalidada com o Auth de staging. A preservação do PDF de contrato e a restauração da mensalidade de R$ 129,00 estão no código atual.

### 2.2 Portão local (obrigatório antes de integrar em `main`)

No PowerShell, na raiz do checkout:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
node scripts/run-sql-tests-local.mjs        # variáveis PG_BIN e PG_MODULES conforme docs/prompts-entrega/STATUS.md
pnpm.cmd build
```

Todos devem terminar com código 0. Registrar as contagens no commit de integração ou no registro do release. Nunca desligar teste, tipo ou regra para passar.

### 2.3 Regras de migration

1. Migration nova a cada mudança; nunca editar arquivo já aplicado em algum ambiente.
2. **Compatível com a imagem anterior (expandir → migrar → contrair):** um release só adiciona (colunas anuláveis ou com padrão, tabelas, funções novas, versões novas de RPC). Remover ou renomear só num release seguinte, depois que nenhuma imagem ativa usa o antigo. Assim o rollback da imagem funciona sem desfazer o banco.
3. Quando uma migration quebra a imagem anterior de propósito (caso da `202611260321`), o registro do release diz isso e o procedimento pausa as rotinas afetadas antes de aplicar (§2.5, passo 8).
4. Cada migration tem teste em `tests/db/` e passa no Postgres descartável com todo o histórico.
5. **Registro de aplicação no banco** (F17-03): tabela `ops.applied_migrations(version, file_sha256, applied_at, release_tag, applied_by)` gravada pelo script de aplicação. O inventário deixa de depender de comparação manual.
6. Aplicação sempre pelo script (F17-04): confere ordem, checksum e o que já está aplicado; roda cada arquivo com `psql -v ON_ERROR_STOP=1 --single-transaction`; para no primeiro erro.

### 2.4 Artefato

- O build roda **fora da VPS** (regra do `AGENTS.md`), a partir do commit de `main` com a tag do release, em checkout limpo.
- Se uma migração de plataforma remover o rótulo Git da imagem ativa, a reconciliação é pontual: informe o digest e `BUILD_ID` observados e o manifesto arquivado da release correspondente. `prepare.py` confirma que revisão, nome da imagem e `BUILD_ID` coincidem e fixa o SHA-256 desse manifesto; `activate.sh` exige o mesmo hash no arquivo arquivado do servidor para ativação e rollback. Se staging já estiver num descendente dessa base, registra-se também sua revisão exata. O novo app recebe o rótulo normal do release, encerrando a exceção para os releases seguintes.
- `py deploy/release/prepare.py --base <sha da imagem base> --output <pasta nova>` compila com os dois `NEXT_PUBLIC_*` públicos, empacota `.next/standalone` (links materializados), `.next/static` e `public`, e gera `app.tar.gz`, `app.sha256` e o manifesto (commit, BUILD_ID, migrations do release, imagem base). `--dry-run` para conferir sem compilar.
- Imagem na VPS só por cópia: `deploy/release/Dockerfile.copy` (`FROM crediario-boletos:release-<atual>`), mantendo o `node_modules` Linux da base, com o rótulo `org.opencontainers.image.revision=<sha>`.
- **Lockfile alterado:** o caminho por cópia não serve, porque as dependências nativas (sharp, por exemplo) precisam ser instaladas para Linux. Enquanto não houver máquina de build Linux, um release que muda o lockfile fica bloqueado. **[DECISÃO D23]** escolher entre: (a) máquina de build Linux temporária, fora da VPS, só para `pnpm install --frozen-lockfile --prod` e geração da imagem base; (b) contêiner de build com limite de CPU e memória na VPS, fora do horário de uso, só para instalar dependências (sem compilar o Next), exigindo mudar a regra do `AGENTS.md`. Recomendação: (a).

### 2.5 Procedimento de release (passo a passo)

Quem executa: a pessoa responsável ou um agente com a autorização do `AGENTS.md`. Cada passo registra resultado no registro do release (`docs/release/registro/<tag>.md`, F17-06).

**Antes**

1. Conferir que não há release em andamento e que o horário está na janela (§2.7).
2. `git fetch`; confirmar que o commit é de `main` e criar a tag `release-<sha>`.
3. Rodar o portão local (§2.2) no checkout limpo da tag.
4. Listar as migrations do release (diferença entre `ops.applied_migrations` da produção e o repositório) e conferir que todas são compatíveis com a imagem anterior; anotar as exceções.
5. Gerar o artefato (§2.4) e o manifesto; conferir `app.sha256`.

**Homologação**

6. Enviar artefato, manifesto, `Dockerfile.copy` e migrations à pasta do release na VPS (`/opt/crediario-boletos/releases/<sha>/`); `sha256sum -c app.sha256`.
7. Montar a imagem por cópia e validar em contêiner isolado (`deploy/release/verify-candidate.sh`, F17-02): sobe sem rede de produção, confere `/api/ready`, páginas de entrada dos três hosts e o `BUILD_ID`.
8. Homologação: backup do banco de homologação; pausar as rotinas com `cron-pause.sh staging pause` e depois retomá-las com `cron-pause.sh staging resume`; aplicar migrations pelo script; ativar a imagem (`activate.sh`); retomar as rotinas; rodar `deploy/run-tests.sh` (smoke e jornadas) e, se o release toca dinheiro, a rodada no Asaas sandbox do `docs/qa/homologacao-asaas.md`.
9. Só seguir se tudo passou. Falha → corrigir em `main` e recomeçar com nova tag.

**Produção**

10. Backup completo (`deploy/backup.sh`) e conferência (`deploy/backup-verify.py`); anotar o caminho e o hash.
11. Pausar as rotinas (F17-05) e esperar as chamadas em curso terminarem (as travas por rotina ficam livres).
12. Aplicar as migrations pelo script, em transação única por arquivo, parando no primeiro erro.
13. Ativar a imagem com `activate.sh`: guarda a tag atual como `rollback-pre-<sha>`, troca o contêiner, espera `healthy`.
14. Conferir: `/api/ready` 200; `/entrar` 200 em `crediario` e `adminboletos`; login de teste nos dois painéis; `Monitoramento do sistema` sem erro; log do app sem erro novo.
15. Retomar as rotinas e acompanhar uma execução de cada (heartbeat atualizado).
16. Observar por 30 minutos: erros do app, fila do webhook, rotinas, chamados.
17. Fechar o registro do release: tag, SHA, imagem, migrations aplicadas, resultados, horário, responsável.

### 2.6 Volta atrás (rollback)

| Situação | Ação |
| --- | --- |
| Falha até o passo 13 sem migration aplicada | Não ativar; manter a imagem atual |
| Imagem nova com erro e migrations compatíveis | `activate.sh` com a tag `rollback-pre-<sha>`; conferir os passos 14 e 15 |
| Migration incompatível com a imagem anterior (anotada no passo 4) | Corrigir para frente com hotfix; se impossível, restaurar o banco do backup do passo 10 **somente com decisão do responsável**, sabendo que perde as gravações feitas depois do backup |
| Dados corrompidos | Parar as rotinas, preservar evidências, seguir `docs/runbooks/recuperacao-desastre.md` |

Critério para voltar atrás sem discussão: erro 5xx acima do normal por 5 minutos, falha de login, rotina financeira falhando, ou qualquer valor de dinheiro errado.

### 2.7 Janela e frequência

- Releases normais: de segunda a quinta, depois das 20h (fora do horário de análise das lojas e das cobranças), no máximo um por noite.
- Não publicar nos dias de geração de mensalidade nem com homologação financeira em curso.
- Hotfix de segurança ou dinheiro: a qualquer hora, com o mesmo procedimento.
- Funções novas entram desligadas por flag (F14-01) e são ligadas depois, sem novo deploy.

### 2.8 Segredos e configuração

- Segredos só no `app.env` (e `vision.env`) da VPS e no cofre do responsável; nunca na imagem, no Git ou em log.
- No build entram apenas `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- Variável nova: documentar em `.env.example` (sem valor), no registro do release e conferir a presença antes de ativar (o `verify-candidate.sh` falha se faltar variável obrigatória).
- Rotação conforme `docs/runbooks/README.md`.

### 2.9 Depois do release

- Use `cron-pause.sh production pause` antes de uma intervenção que exija parar as rotinas. O comando impede novos disparos e espera as rotinas em curso. Após a intervenção, `cron-pause.sh production resume` registra a retomada antes de liberar o agendamento. A tela de saúde mostra a pausa e continua exibindo o estado dos backups.
- Monitoramento contínuo: `Monitoramento do sistema` no operador, `/api/cron/saude`, monitor externo dos três hosts (plano F9-07).
- Backup diário com cópia externa e ensaio mensal de restauração (`docs/runbooks/backup-externo.md`, `recuperacao-desastre.md`).
- Revisão mensal de dependências (`docs/runbooks/README.md`).

---

## Parte 3 — Tarefas para fechar o que falta (F17)

| ID | Tarefa | Pronto quando |
| --- | --- | --- |
| F17-01 | **Colocar `main` em dia**: integrar `fullfocussdev/implementacao-auditoria-20261125` e os ramos `ao/*` ainda abertos em `main`, resolvendo conflitos sem perder funcionalidade; conferir que o commit em produção está contido em `main`; criar a tag do release atual | `git merge-base --is-ancestor <sha em produção> origin/main` verdadeiro; portão local passa em `main` |
| F17-02 | **Versionar `verify-candidate.sh` e `activate.sh`** em `deploy/release/`, a partir do modelo em `/opt/crediario-boletos/releases/35b74bf/` (copiar o conteúdo pelo responsável; sem segredos), parametrizados por tag e SHA, com conferência de variáveis obrigatórias | Scripts no Git, revisados, usados no próximo release |
| F17-03 | **Registro de migrations no banco**: migration que cria o esquema `ops` (sem acesso para `anon` e `authenticated`) e a tabela `ops.applied_migrations`; preenchimento inicial a partir do inventário conferido de cada ambiente (`docs/release/migrations-pendentes.md`) | Tabela existe nos dois ambientes com o histórico conferido |
| F17-04 | **Script de aplicação** `deploy/release/apply-migrations.sh`: recebe a pasta do release, compara com `ops.applied_migrations`, confere checksum dos já aplicados, aplica os novos em ordem com `ON_ERROR_STOP` e transação única, registra cada um, para no primeiro erro; modo `--plan` só lista | Testado na homologação; recusa arquivo alterado |
| F17-05 | **Pausa das rotinas**: `deploy/cron.sh` não chama nada quando existir `/opt/crediario-boletos/cron-paused`; o monitor mostra "rotinas pausadas" em vez de alerta de atraso | Teste do script; monitor reconhece a pausa |
| F17-06 | **Registro de releases** em `docs/release/registro/<tag>.md` com modelo (tag, SHA, imagem, migrations, portão local, homologação, produção, observação, rollback) | Modelo criado e usado no próximo release |
| F17-07 | **Decisão D23** (build com lockfile alterado) e implementação do caminho escolhido | Um release com lockfile alterado passa pelo fluxo |
| F17-08 | **Atualizar `AGENTS.md`**: remover a autorização de contingência que fala em GitHub Actions; trocar "sincronize com `origin/main`" pela regra de §2.1; autorizar `crediario_staging` junto com `crediario`; apontar para este documento | `AGENTS.md` sem contradições com este documento |
| F17-09 | **Teste de compatibilidade de migration**: roteiro que aplica as migrations do release sobre o banco descartável e roda o smoke da **imagem anterior** contra ele | Roda no portão de releases que têm migration |
| F17-10 | **Monitor externo** dos três hosts e do `/api/ready`, com alerta ao responsável | Alerta testado |

## Decisão nova

| ID | Pergunta | Recomendação |
| --- | --- | --- |
| D23 | Como gerar a imagem quando o lockfile muda, já que não se compila na VPS e não há Docker neste computador? | Máquina de build Linux temporária fora da VPS, usada só nesses releases |
