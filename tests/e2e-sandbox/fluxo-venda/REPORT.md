# Relatório E2E Sandbox — Fluxo Completo de Venda a Crédito (`c76fe912`)

**Ambiente:** VPS sandbox `credmais-sandbox-dev` (`srv2261658`), checkout `/opt/credmais-sandbox/app` em `main c76fe912`, prévia em `http://127.0.0.1:3100`, execução sequencial sob `flock /opt/credmais-sandbox/check.lock`.  
**Suítes executadas:** `01-ficha-proposta-e-decisoes.mjs`, `02-venda-contrato-cliente-identidade.mjs`, `03-entrega-posvenda-cancelamento.mjs`.  
**Resumo numérico:** 84 verificações aprovadas (OK), **4 problemas reais encontrados** (3 `BROKEN`, 1 `WRONG DATA` + `UNCLEAR`), **4 fronteiras `BLOCKED` esperadas** (integrações não configuradas no sandbox).

---

## BROKEN

### 1. RPC `public.customer_contract_face_capture_info` falha com erro `25006` (`UPDATE in a read-only transaction`)
- **Módulo:** Aceite de contrato com identidade no app do cliente (`/api/cliente/aceite/identidade`)
- **Papel:** `customer`
- **Passos:**
  1. Cliente autentica no app via `POST /api/cliente/entrar` (recebe sessão válida `__Host-cmp_cliente`).
  2. Com uma venda ativa e contrato pendente (`identity_required = true`), invocar `customer_contract_face_capture_info(p_token, p_sale_id)` (chamada internamente por `GET` e `POST /api/cliente/aceite/identidade`).
- **Esperado:** `HTTP 200` com `{ state: "collect", document_path, document_id, ... }` (ou `"not_required"` se `identity_required = false`).
- **Atual:** `HTTP 405` com `{"code":"25006","message":"cannot execute UPDATE in a read-only transaction"}`. A função `public.customer_contract_face_capture_info` foi declarada `STABLE`, mas chama `private.customer_session_cpf(p_token)`, que executa `UPDATE public.customer_sessions SET last_seen_at = now()`. Por causa disso, `GET` e `POST /api/cliente/aceite/identidade` falham com `HTTP 503 {"error":"unavailable"}` mesmo se `CONTRACT_IDENTITY_CAPTURE_ENABLED=1` for ativado.
- **Evidência:** Resposta PostgREST `HTTP 405 {"code":"25006","details":null,"hint":null,"message":"cannot execute UPDATE in a read-only transaction"}`; `\sf public.customer_contract_face_capture_info` confirma `LANGUAGE plpgsql STABLE SECURITY DEFINER`; `\sf private.customer_session_cpf` confirma `update public.customer_sessions set last_seen_at = now()`.
- **Arquivo:linha:** `supabase/migrations/202612110545_customer_contract_face_capture.sql:4` e `supabase/migrations/202612220553_contract_identity_status_visibility.sql:4-5` (deve ser `VOLATILE`, não `STABLE`).

### 2. Botão "Aceitar contrato" no App do Cliente fica travado quando `CONTRACT_IDENTITY_CAPTURE_ENABLED=0`, mesmo para contratos sem exigência de identidade (`identity_required=false`)
- **Módulo:** Aceite de contrato no app do cliente (`/cliente/compras/[saleId]` + `/api/cliente/aceite/identidade`)
- **Papel:** `customer`
- **Passos:**
  1. Com `platform_settings.contract_identity_required = false` e `CONTRACT_IDENTITY_CAPTURE_ENABLED=0` (configuração ativa do sandbox), criar venda com `sale_contracts.identity_required = false`.
  2. Cliente faz login no app (`/cliente`) e abre `/cliente/compras/[saleId]`.
  3. O componente `AppContractAccept` executa `GET /api/cliente/aceite/identidade?sale_id=<saleId>` no `useEffect`.
- **Esperado:** `GET /api/cliente/aceite/identidade` retornar `HTTP 200 {"state":"not_required"}` para contratos com `identity_required = false`, liberando o botão "Aceitar contrato".
- **Atual:** `GET /api/cliente/aceite/identidade` retorna `HTTP 503 {"error":"unavailable"}` antes de consultar o contrato. `AppContractAccept` define `identityStatus = "unavailable"`, o que mantém `identityRequired = true` (`!["not_required", "ready"].includes(identityStatus)`) e desabilita permanentemente o botão `Aceitar contrato`, exibindo *"Não foi possível verificar a identidade agora. Recarregue a página em alguns instantes."* (enquanto `POST /api/cliente/aceite` chamado diretamente aceita normalmente com `HTTP 200 {"result":"accepted"}`).
- **Evidência:** `contract.identity_required=false`, `GET /api/cliente/aceite/identidade?sale_id=<id>` → `HTTP 503 {"error":"unavailable"}`; `POST /api/cliente/aceite` → `HTTP 200 {"result":"accepted","entry_charge":"not_configured"}`, `sale_contracts.status='accepted'`, `accepted_channel='customer_session'`.
- **Arquivo:linha:** `src/app/api/cliente/aceite/identidade/route.ts:24` e `src/app/cliente/(app)/contract-accept.tsx:33-39,77,93`.

### 3. `/operador/identidade` quebra ao listar capturas pendentes por falta da coluna `valid_until` (migration `202612220553` pendente no banco + ausência de fallback em `formatDateTime`)
- **Módulo:** Fila de revisão de identidade do operador (`/operador/identidade`)
- **Papel:** `operator`
- **Passos:**
  1. Registrar uma captura pendente via `submit_contract_identity_capture`.
  2. Confirmar que `list_contract_identity_reviews()` retorna 1 item pendente.
  3. Abrir `GET /operador/identidade` autenticado como operador admin (`aal2`).
- **Esperado:** Página renderizar a tabela de revisões pendentes com o nome do cliente e o prazo (`valid_until`).
- **Atual:** No banco do sandbox em `c76fe912`, `supabase/migrations/202612220553_contract_identity_status_visibility.sql` existe no repositório mas não foi aplicada ao Postgres (`list_contract_identity_reviews()` retorna 8 colunas, sem `valid_until`). Ao renderizar `<time dateTime={review.valid_until}>{formatDateTime(review.valid_until)}</time>` com `review.valid_until === undefined`, o render falha (retorna `HTTP 200` sem listar o item pendente).
- **Evidência:** `list_contract_identity_reviews()` retornou `HTTP 200` com 1 item sem chave `valid_until`; `GET /operador/identidade` retornou `HTTP 200` sem o nome do cliente; `\sf public.list_contract_identity_reviews` confirmou ausência de `valid_until`; `/opt/credmais-sandbox/logs/migrations.log` termina em `202612100544_cellular_imei_reservations.sql`.
- **Arquivo:linha:** `src/app/operador/identidade/page.tsx:15,35` (sem guarda para `valid_until` ausente) e `supabase/migrations/202612220553_contract_identity_status_visibility.sql:93-105` (pendente de aplicação no sandbox).

---

## WRONG DATA

### 4. Tela `/operador/cancelamentos` exibe o nome da loja na coluna `Cliente` (e omite o cliente na tabela e no drawer)
- **Módulo:** Pedidos de cancelamento (`/operador/cancelamentos`)
- **Papel:** `operator`
- **Passos:**
  1. Loja solicita cancelamento de uma venda ativa (`request_sale_cancellation`).
  2. Operador abre `GET /operador/cancelamentos`.
- **Esperado:** A coluna `Cliente` exibir o nome do cliente da venda (além da loja) e o drawer lateral identificar claramente cliente e loja.
- **Atual:** A tabela declara `<th>Cliente</th>`, mas a célula renderiza `{store}` (`Loja QA Sandbox`); o nome do cliente (`Gabriel Cancelamento QA`) não aparece em nenhum ponto da página nem do drawer (a página nem busca `customers`/`applications`).
- **Evidência:** `GET /operador/cancelamentos` retornou `HTTP 200` com `hasCustomerName=false` e `hasStoreName=true` (texto do motivo presente na mesma linha).
- **Arquivo:linha:** `src/app/operador/cancelamentos/page.tsx:22,33-34`.

---

## UNCLEAR

### 5. `/operador/cancelamentos` descarta os códigos de erro específicos da decisão de cancelamento
- **Módulo:** Pedidos de cancelamento (`/operador/cancelamentos`)
- **Papel:** `operator`
- **Passos:** Quando `decideSaleCancellation` redireciona para `/operador/cancelamentos?erro=nao-cancelavel`, `?erro=cobranca` ou `?erro=permissao`.
- **Esperado:** Informar ao operador o motivo real (ex.: venda já entregue/antecipada, falha ao cancelar cobrança no Asaas, ou falta de permissão financeira).
- **Atual:** Qualquer valor em `params.erro` exibe a mensagem genérica `"Não foi possível registrar a decisão. Confira o pedido e tente novamente."`.
- **Arquivo:linha:** `src/app/operador/cancelamentos/page.tsx:28` (vs redirecionamentos em `src/app/actions/store-tools.ts:169,177,179,188`).

---

## MISSING

Nenhum passo operacional ausente adicional identificado além dos bloqueios acima.

---

## BLOCKED (esperados no sandbox — integrações não configuradas)

1. **`POST /api/cliente/codigo`** → `HTTP 503 {"error":"delivery_unavailable"}` (`src/app/api/cliente/codigo/route.ts:32`) — WhatsApp (Evolution) e Resend não configurados no sandbox.
2. **`POST /api/cliente/link`** → `HTTP 503 {"error":"delivery_unavailable"}` (`src/app/api/cliente/link/route.ts:51`) — WhatsApp não configurado no sandbox.
3. **`POST /api/identidade/contrato/[token]`** → `HTTP 404 {"error":"closed"}` (`src/app/api/identidade/contrato/[token]/route.ts:27`) — `CONTRACT_IDENTITY_CAPTURE_ENABLED=0` no sandbox (toda a camada de banco/Storage/revisão do operador/aceite com identidade foi testada diretamente e passou).
4. **Emissão automática de Pix da entrada após aceite (`issueEntryCharge`)** → `entry_charge: "not_configured"` (`src/lib/bank/entry-charge.ts:52`) — Asaas não configurado no sandbox (não gera código Pix simulado).

---

## Cobertura validada com sucesso (84 checks OK)

- **Ficha e proposta (`01-ficha-proposta-e-decisoes.mjs` — 29/29 OK):** autoatendimento (`/api/ficha/[slug]` → `pre_applications` → `/loja/fichas` → `/loja/solicitacoes/nova?ficha=<id>`); criação atômica de cliente + rascunho + despesas (`save_store_application_draft`); recusa de lista vazia e documento ausente no Storage (`23503`); envio com 6 documentos reais (`submit_application`) e aparição em `/operador/fila`; `start_application_review`; `needs_information` + bloqueio de troca de CPF + reenvio parcial mantendo 6 ativos; `rejected` + bloqueio de `complete_sale`; `approved` com bloqueio acima do proposto e cálculo exato em centavos (`sale=150000`, `entry=30000`, `6x`, `1000 bps` → `total=210000`, `parcela=35000`); `cancel_application` bloqueando venda posterior.
- **Venda, parcelas, portal, login e aceite (`02-venda-contrato-cliente-identidade.mjs`):** `complete_sale` com entrada (`entry_status='pending'`, 6x `35000`, soma exata `210000`, vencimentos mensais corretos) e sem entrada com divisão inexata (`entry_status='not_required'`, 3x `33334/33333/33333`, soma exata `100000`); contrato gerado com `identity_required=true`, valores e CPF; portal `/c/[token]` (`noindex`/`no-store`, `contract_payment_allowed=false` antes do aceite, PDF, `revoke_portal_links`); login real em `POST /api/cliente/entrar` (`401 wrong_code` + `200` com cookie `__Host-cmp_cliente` + `/cliente/inicio` e `/cliente/compras/[saleId]`); aceite com identidade via portal (`400 consent_required`, `409 identity_required`, `submit_contract_identity_capture`, `review_incomplete` antes de abrir artefatos, abertura auditada dos 4 artefatos em `/api/operador/identidade/[id]/[artifact]`, `review_contract_identity('approved')`, `name_mismatch`, `POST /api/contratos/aceite` persistindo PDF SHA-256 + `identity_verification_id` + liberando parcelas no portal); aceite via `POST /api/cliente/aceite` (`accepted_channel='customer_session'`).
- **Entrada, entrega, pós-venda e cancelamento (`03-entrega-posvenda-cancelamento.mjs` — 26/27 OK):** bloqueio de baixa de entrada pela loja (`42501`), baixa manual pelo operador (`entry_status='paid'`) refletida no portal; entrega em `sale_deliveries` (agendamento, confirmação, serial, garantia 12 meses) visível na loja e em `customer_purchase_extras`; pós-venda (`store_add_aftersale_event` com recusa de data passada + idempotência por `request_key`, `/loja/pos-venda`, `case_followup_aftersales`, `case_followup_record` `in_review` → `resolved`, isolamento de nota interna sigilosa no app `/cliente/pos-venda`, parcelas intactas); cancelamento (pedido da loja recusado mantendo venda ativa, devolução aprovada cancelando venda/proposta/parcelas e preservando contrato aceito com alertas no portal e app, regra de bloqueio `delivered` após entrega com aviso na ficha da loja, e `cancel_sale` direto em venda não entregue preservando `entry_status='paid'` e gravando auditoria `sale.cancelled`).
