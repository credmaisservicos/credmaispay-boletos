# Testes E2E no Sandbox — Fluxo Completo de Venda a Crédito

Suíte executável em Node (`.mjs`) para validar, como usuários reais no sandbox (`credmais-sandbox-dev`), todo o ciclo de vida de uma venda a crédito:

1. **`01-ficha-proposta-e-decisoes.mjs`**
   - Ficha pública de autoatendimento (`/api/ficha/loja-teste-qa-sandbox`) + abertura pela loja (`/loja/fichas`).
   - Criação atômica de cliente + rascunho de proposta com despesas (`save_store_application_draft`).
   - Validações de documentos e envio (`submit_application`) com conferência exata em centavos.
   - Análise do operador (`start_application_review`) com os 3 desfechos:
     - **Pedir informação** (`needs_information`) → bloqueio de troca de CPF → reenvio parcial pela loja.
     - **Recusar** (`rejected`) → bloqueio de `complete_sale`.
     - **Aprovar** (`approved`) → conferência de valores exatos em centavos (venda R$ 1.500,00 / entrada R$ 300,00 / 6x / 1000 bps = total R$ 2.100,00, parcelas R$ 350,00) e limite de aprovação acima do proposto.
   - Cancelamento de proposta aprovada antes da venda (`cancel_application`).

2. **`02-venda-contrato-cliente-identidade.mjs`**
   - Conclusão de venda (`complete_sale`) com entrada (6x) e sem entrada com divisão inexata (R$ 1.000,00 em 3x = 33334 + 33333 + 33333 centavos, soma exata 100000).
   - Link do portal do cliente (`/c/[token]`): visualização, bloqueio de pagamento antes do aceite, PDF (`/c/[token]/contrato`) e revogação (`revoke_portal_links`).
   - Login do cliente no app (`/cliente`): fronteiras esperadas (`BLOCKED`) em `/api/cliente/codigo` e `/api/cliente/link` sem WhatsApp/Resend no sandbox + verificação real de código em `POST /api/cliente/entrar`, cookie `__Host-cmp_cliente` e páginas `/cliente/inicio` e `/cliente/compras/[saleId]`.
   - Aceite de contrato **com identidade** no portal (`/api/identidade/contrato/[token]` → fila `/operador/identidade` → bloqueio `review_incomplete` antes de abrir artefatos → abertura auditada `/api/operador/identidade/[id]/[artifact]` → aprovação → `POST /api/contratos/aceite` → conferência de PDF SHA-256 + `identity_verification_id`).
   - Aceite de contrato **com identidade** no app do cliente (`/api/cliente/aceite/identidade` → aprovação → `POST /api/cliente/aceite`), fronteira Asaas da entrada (`not_configured`, nunca simulado), e teste de borda para captura expirada (`state='expired'`).

3. **`03-entrega-posvenda-cancelamento.mjs`**
   - Entrada: bloqueio de baixa pela loja (`42501`), baixa manual documentada pelo operador (`mark_entry_paid`) e reflexo no portal.
   - Entrega (`sale_deliveries`): agendamento e confirmação com serial/garantia/checklist, visível na loja e em `customer_purchase_extras`.
   - Pós-venda: `store_add_aftersale_event` (validação de data passada + idempotência por `request_key`), acompanhamento do operador (`case_followup_record`: `in_review` → `resolved`), verificação de privacidade no app do cliente (`public_message` visível, nota interna `notes` nunca exposta) e preservação das parcelas.
   - Cancelamento: pedido pela loja + recusa pelo operador (venda segue ativa), pedido de devolução pela loja + aprovação pelo operador (venda + parcelas canceladas, contrato aceito mantido, aviso no portal/app) e cancelamento direto pelo operador (`cancel_sale`) preservando entrada paga.

## Como executar na VPS sandbox (Fase 2)

```bash
cd /opt/credmais-sandbox/current
node --env-file=/opt/credmais-sandbox/private/app.env tests/e2e-sandbox/fluxo-venda/run-all.mjs
```

Variáveis opcionais de override:
- `E2E_BASE_URL` (padrão `APP_URL` ou `http://127.0.0.1:3100`)
- `E2E_STORE_BASE` (padrão `https://$STORE_HOST` ou `E2E_BASE_URL`)
- `E2E_ADMIN_BASE` (padrão `https://$ADMIN_HOST` ou `E2E_BASE_URL`)

## Guardas de segurança

- Todos os scripts abortam fora da VPS `srv2261658` ou sem o marcador `/opt/credmais-sandbox/SANDBOX`.
- Nunca imprimem senhas, tokens, segredos ou códigos MFA.
- Restauram `platform_settings.contract_identity_required` no bloco `finally`.
- Não chamam nem simulam provedores externos (Asaas, WhatsApp, Resend, bureau, IA paga).
