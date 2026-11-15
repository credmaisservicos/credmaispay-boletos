# Achados

Classificação: **execução** = observado em teste local/mock; **estático** = sustentado por código/configuração; **hipótese** = mecanismo plausível ainda não reproduzido no banco/HTTP real.

## P1 — corrigir antes de publicar

### A-01 — Storage permite exceção por RLS da unidade ativa

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202611130186_multiple_units.sql:135-153` usa `not exists` em `public.application_documents` nas policies de select/delete de `storage.objects`; essa tabela tem RLS pela unidade ativa.
- **Cenário:** usuário com acesso às unidades A e B, A ativa, acessa um caminho de B permitido por `unit_application_open`; a subconsulta pode não enxergar o registro de B e tratar objeto registrado como não registrado.
- **Impacto:** leitura ou exclusão direta fora da rota auditada; exige vínculo ao contexto da unidade do objeto, não prova acesso sem vínculo.
- **Correção mínima:** helper privado de existência do registro, restrito ao caminho validado, ou policy que não dependa da visão da unidade ativa. Testar select/delete em duas unidades.

### A-02 — Escrita direta em `customers` não exige capacidade da equipe

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202610310001_initial.sql:308-339` concede insert/update e policies exigem unidade/autoria, mas não `private.store_can('clientes')`/`('vender')`; `save_customer_registration` em migration 176 faz a checagem apenas no fluxo RPC.
- **Cenário:** funcionário com `clientes=false` atualiza cliente visível via PostgREST; caixa sem `vender` insere cliente se preencher unidade/autoria.
- **Impacto:** contorno da permissão aplicada pela interface/action.
- **Correção mínima:** remover escrita direta e centralizar em RPC, ou incluir capacidades nas policies preservando bloqueios de análise/contatos verificados.

### A-03 — Resubmissão de proposta pode contornar visibilidade/capacidade

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202611100155_optical_prescription.sql:9-45` valida unidade ativa, estado e lista de documentos, mas não repete `can_see_application` nem `store_can('vender')`.
- **Cenário:** funcionário limitado às próprias propostas conhece UUID de proposta alheia em `needs_information` e chama a RPC com documentos válidos/anteriores.
- **Impacto:** proposta de outro vendedor pode voltar a `submitted` fora da visibilidade da equipe.
- **Correção mínima:** validar autoria/visibilidade e capacidade dentro da função `SECURITY DEFINER`; adicionar teste SQL com funcionário limitado.

### A-04 — Chargeback é apenas observado, sem revisão financeira

- **Tipo:** execução local com evento sintético e dependências simuladas; sem Asaas real.
- **Evidência:** `src/app/api/webhooks/asaas/route.ts:37` lista eventos tratados e `PAYMENT_CHARGEBACK_REQUESTED` cai em `done("observed")`; há `flag_payment_review` para eventos tratados em outros ramos.
- **Reprodução:** webhook autenticado sintético retornou 200/`observed`, registrou processamento e não chamou revisão.
- **Impacto:** contestação pode não criar pendência humana, embora o pagamento já possa ter baixado obrigação/antecipação.
- **Correção mínima:** encaminhar chargeback para revisão humana, preservando baixa até decisão explícita e mantendo idempotência.

### A-05 — Segundo recebimento não abre conciliação

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202611060123_payment_completion.sql:235-252` retorna `already_paid` quando a parcela já está paga; `src/app/api/webhooks/asaas/route.ts:105-110` só abre revisão quando o resultado não é reconhecido.
- **Cenário:** baixa manual seguida de recebimento do boleto ainda aberto, ou recebimento duplicado de outra origem.
- **Impacto:** novo dinheiro pode ficar registrado como evento sem pendência de conciliação financeira.
- **Correção mínima:** distinguir repetição do mesmo evento de pagamento adicional da obrigação liquidada e encaminhar o segundo caso para revisão.

## P2 — corrigir no ciclo imediato

### A-06 — Cron de boletos pode declarar sucesso após falha de RPC

- **Tipo:** execução local/mock, corroborada estaticamente.
- **Evidência:** `src/lib/bank/boleto-charge.ts:67-80` desestrutura apenas `data` das quatro RPCs de seleção e transforma erro em lista vazia; `src/app/api/cron/boletos/route.ts:11-14` devolve 200 quando `failed` permanece zero.
- **Reprodução:** quatro RPCs simuladas com erro resultaram em `{ issued: 0, cancelled: 0, failed: 0 }`.
- **Impacto:** monitoramento/heartbeat pode indicar saúde quando a emissão não foi consultada.
- **Correção mínima:** propagar erro de consulta/persistência para `failed` e retornar 503 quando a execução não é confiável.

### A-07 — Parcela vencida fica fora da emissão automática

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202611100158_carnet_boletos.sql:8-15` e `202611110159_agreement_boletos.sql:5-10` exigem `due_on >= p_today`.
- **Cenário:** aceite após o vencimento ou indisponibilidade até o dia seguinte deixa parcela sem boleto automático.
- **Impacto:** cobrança pode ficar sem instrumento, sem recuperação explícita.
- **Correção mínima:** fila de recuperação de vencidas, com nova data/encargos definidos por regra de produto e auditoria.

### A-08 — Snapshot de capacidade ignora mudança no parecer detalhado

- **Tipo:** estático.
- **Evidência:** `supabase/migrations/202611130190_payment_capacity.sql:153-161` compara policy/status/documentos/renda/despesas/teto, mas não `p_result` nem `p_surplus` antes de reutilizar versão.
- **Impacto:** reclassificação humana pode não gerar snapshot novo quando números principais não mudam.
- **Correção mínima:** incluir `p_result` e `p_surplus` na identidade do snapshot ou versionar sempre uma decisão humana diferente.

### A-09 — Fila de IA tem head-of-line blocking

- **Tipo:** estático.
- **Evidência:** `src/app/api/cron/analise-ia/route.ts:62-68` busca primeiro 50 `submitted` e só depois remove os que já têm parecer; `src/lib/ai/statement-extraction.ts:19-27` busca 40 aplicações e filtra documentos pendentes depois.
- **Impacto:** se o prefixo estiver cheio de itens já processados, propostas posteriores podem não ser atendidas.
- **Correção mínima:** filtrar pendência na consulta/RPC antes do limite e usar claim/lock por item.

### A-10 — Parecer automático não considera propostas já assumidas

- **Tipo:** estático.
- **Evidência:** `start_application_review` leva proposta a `in_review`; `src/app/api/cron/analise-ia/route.ts:62-68` seleciona exclusivamente `submitted`.
- **Impacto:** assumir a análise antes do cron pode impedir o parecer automático esperado.
- **Correção mínima:** definir contrato de estados: incluir `in_review` quando permitido, ou impedir claim humano enquanto a etapa automática estiver pendente.

### A-11 — Convite privilegiado cria cliente admin antes de garantir MFA obrigatório

- **Tipo:** execução de controle de fluxo com dependências simuladas; bypass real não confirmado.
- **Evidência:** `src/lib/auth/access.ts:34-39` exige AAL2 apenas quando há fator verificado; `src/app/actions/operator-team.ts:25-32` cria cliente admin no fluxo de convite. Reprodução observou `SERVICE CLIENT CREATED` e `SERVICE INVITE REACHED` antes da RPC de atribuição.
- **Impacto:** efeito externo/privilegiado pode ocorrer antes de uma política de MFA negar atribuição.
- **Correção mínima:** validar obrigação de MFA no servidor antes de qualquer `createSupabaseAdminClient()`/invite em convites de operador ou loja.

### A-12 — CI de build tem permissão de conteúdo maior que o necessário

- **Tipo:** estático.
- **Evidência:** `.github/workflows/docker.yml:12-14` e `vision.yml:12-14` usam `contents: write`; o fallback de release usa `gh release create` nas linhas 85 e 92.
- **Impacto:** comprometimento de dependência ou step de build pode escrever no repositório/releases, além de publicar imagem.
- **Correção mínima:** separar job de release com permissão mínima e deixar build/test com `contents: read`; revisar necessidade de `packages: write` por job.

## P3 — corrigir junto da documentação

### A-13 — Documentação operacional diverge da implementação/configuração

- **Tipo:** estático.
- **Evidência:** `PRODUCT.md:60` documenta fila em memória de 3.000, mas a tela usa `operator_analysis_queue`; `docs/operacao-visao.md:15` informa 1 vCPU/1 GB e `deploy/vision/docker-compose.yml:19` define 0,75 CPU/768 MB.
- **Impacto:** runbook e expectativa de capacidade podem orientar operação incorreta.
- **Correção mínima:** atualizar documentos a partir da configuração efetivamente aplicada e incluir origem/commit.

## Hipóteses que não entram na contagem

- renegociação versus baixa pode ter interleaving entre contagem e lock;
- cancelamento versus envio de antecipação pode cruzar estados sem revalidação;
- CSRF entre subdomínios pode depender de cookies/origens efetivas;
- administração de equipe pode alterar `active` globalmente; a interface avisa isso explicitamente.

Esses casos exigem PostgreSQL/HTTP isolado e duas sessões; não foram promovidos a achado confirmado.
