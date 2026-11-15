# Ameaças e permissões

## Modelo de confiança

1. Usuário interno autentica no Supabase Auth.
2. `getAccessContext()` valida usuário, membership, unidade ativa e AAL2 quando aplicável.
3. Pages/actions exigem papel/capacidade.
4. Cliente Supabase com sessão aplica RLS; funções SQL repetem regras críticas.
5. Cliente administrativo só é criado no servidor e deve ocorrer depois da autorização.
6. Cliente final usa token aleatório, hash persistido e RPCs vinculadas à venda.

## Matriz resumida

| Ator | Escopo esperado | Controles encontrados | Exceção auditada |
|---|---|---|---|
| Operador administrador | plataforma | `requireRole`, `operatorCan`, RLS/funções | A-11 ordem do efeito privilegiado |
| Operador analista/financeiro | funções concedidas | permissões específicas e RPCs | validar cobertura de toda escrita direta |
| Loja admin | unidade administrada | unidade ativa, `store_can`, RLS | A-01 e A-02 |
| Funcionário | unidade e capacidade | visibilidade própria/equipe, capabilities | A-02 e A-03 |
| Cliente autenticado | próprias compras | sessão CPF/cliente, RPCs | sem vazamento confirmado nesta etapa |
| Portador de link | venda/token | token hash, expiração e escopo | dependente de testes HTTP reais |
| Worker/cron | tarefa específica | Bearer/HMAC, service role | A-06 e A-09 no processamento |
| Storage privado | objeto autorizado | bucket privado, URL curta, auditoria | A-01 em policy direta |

## Ameaças prioritárias

- IDOR/escopo: testar Storage, clientes e resubmissão alternando unidade ativa e papel.
- Escrita direta via PostgREST: políticas devem exigir a mesma capacidade das actions/RPCs.
- Financeiro: chargeback, segundo recebimento, vencimento passado e falhas parciais precisam de estados de revisão explícitos.
- Fila assíncrona: limites devem ser aplicados depois da seleção de pendências e com claim concorrente.
- Segredo de CI: reduzir permissões de jobs de build e separar publicação de release.
- MFA: nenhum efeito com service role deve preceder a verificação da obrigação de MFA.

## Testes de abuso ainda necessários

Não executados contra PostgreSQL/Storage real: leitura e exclusão direta de objeto de outra unidade, update/insert direto em `customers` sem capacidade, `submit_application` em proposta alheia, convite sem MFA obrigatório, ataque CSRF entre subdomínios e interleavings de acordo/baixa/antecipação.
