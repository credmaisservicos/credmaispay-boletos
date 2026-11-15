# Contexto e arquitetura

## Baseline

| Campo | Valor |
|---|---|
| Data | 2026-11-15 |
| Branch | `main` |
| Commit | `271af39d9bf0b46455bfacdfb5aa9d91730c1a54` |
| Árvore inicial | limpa |
| Estado final | somente `docs/auditoria/` novo; nenhum arquivo de produto alterado |
| Produto | CredMaisPay Boletos |
| README na raiz | ausente |
| Documentos lidos | `AGENTS.md`, `CLAUDE.md`, `PRODUCT.md` |

## Componentes

| Camada | Evidência |
|---|---|
| Web | Next.js 16.4.3, App Router, Server Components, 207 `page.tsx` |
| Backend web | 75 `route.ts`, incluindo 40 em `/api`; 75 arquivos de actions inventariados |
| Identidade | Supabase Auth, membership, unidade ativa por requisição, MFA/AAL2 |
| Cliente final | sessão própria com token aleatório, hash no banco e cookie protegido |
| Banco | Supabase/Postgres, RLS, funções `SECURITY DEFINER`, 179 migrations |
| Financeiro | Asaas, operações idempotentes, webhooks e crons |
| Visão | serviço Python com ONNX/OpenCV/RapidOCR/PDFium |
| Entrega | GitHub Actions, imagem Docker e artefato por commit |

## Domínios percorridos

Operador: fila, análise de crédito, lojas, clientes, vendas, cobranças, acordos, conciliação, repasses, tesouraria, auditoria, LGPD e configurações.

Loja: propostas, clientes, vendas, catálogo/estoque, consultas, orçamento, agenda, pós-venda, recebíveis, caixa, equipe e unidades.

Cliente/portal: login, compras, contratos, documentos, pagamentos, negociações, suporte, identidade e links públicos.

Rua: fichas, oportunidades, agenda, metas e comissões.

## Controles observados

- `requireRole()`/helpers de contexto são usados em páginas e actions relevantes.
- A unidade ativa é validada por banco; UUID no cabeçalho não concede acesso por si só.
- O cliente administrativo é `server-only`; URLs de documentos privados são assinadas após autorização e auditoria.
- O parecer de IA é sugestão; aprovação automática é configurável e desligada por padrão.
- Valores monetários usam centavos; taxas usam basis points.
- Webhooks e crons têm autenticação e idempotência nos fluxos examinados.
- Demo/preview é explicitamente somente leitura.

## Limitações da coleta

O Graphify foi executado em modo determinístico `--code-only --no-cluster`; 211 SQL não tiveram AST porque `tree_sitter_sql` não estava instalado. O código SQL crítico foi revisado manualmente. Não foram instaladas dependências.

Não foi possível abrir servidor local ou executar a suíte completa no Windows por `spawn EPERM`. O build não conseguiu baixar a fonte Google. Nenhum segredo, credencial real, Docker, WSL ou produção foi usado.
