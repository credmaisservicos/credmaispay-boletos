# Implementação da auditoria de frontend e design

**Objetivo:** resolver os 20 pontos da auditoria e organizar as jornadas móveis do cliente, loja e operador.
**Referência:** `docs/reviews/2026-11-06-auditoria-frontend-design.md`.
**Arquitetura:** reaproveitar componentes e consultas existentes, manter autorização no servidor, melhorar os estados e a apresentação sem alterar regras financeiras. Next 16.4.3, React 19, TypeScript, Tailwind 4.

## Restrições

- Sem dependências novas, migrations ou mudanças de autenticação/RLS.
- Dinheiro em centavos; decisão de crédito humana; separar papéis.
- Preservar alterações locais e instruções AGENTS.md; ler documentação Next instalada antes de alterar APIs.
- Não adicionar nem executar testes automatizados nesta solicitação. Revisão estática, lint, tipos e compilação são os controles disponíveis.
- Edições divididas por arquivos: cliente, loja, operador e base compartilhada. Nenhum implementador altera arquivos de outra área nem cria subagentes.
- Publicação continua autorizada pela solicitação anterior de atualizar os apps ao finalizar, usando o pipeline existente e o mesmo commit no VPS.

## Plano e progresso

- [x] Cliente: pontos 2, 7–10, 18; saldo/acordo/entrada, Pix/expiração/retorno, ampliação e privacidade, períodos, prioridade das tarefas. Arquivos de `src/app/cliente`, `src/lib/customer/payments.ts` e `src/styles/cliente-home.css`.
- [x] Loja: pontos 4–6, 12, 16, 17, 19; ficha, rascunho, checklist, CSV, rótulos, financeiro móvel e progresso/revisão. `application-form.tsx`, páginas/componentes store e `loja-mobile.css`/`loja-wave.css`.
- [x] Operador: pontos 1, 13–15, 17; reinício de estado, retornos reais, relatórios indisponíveis, recuperação de senha, cobrança móvel e análise com contexto. Páginas operador, componentes exclusivos, `operador-wave.css`, recuperação de senha.
- [x] Base compartilhada: pontos 3, 11, 20; tokens do portal, aparência inicial/sistema/seleção explícita, escala visual, navegação/busca, estados compartilhados. `app/layout.tsx`, `globals.css`, `theme-toggle.tsx`, `app-shell.tsx`, `shell/topbar-tools.tsx`, componentes auxiliares novos se necessários.
- [x] Revisar os quatro conjuntos e corrigir falhas de integração.
- [x] Rodar lint, tipos e build; tentar prévia nas guias existentes sem reduzir janela. Registrar o que não puder ser conferido.
- [ ] Sincronizar origin/main, registrar commit, executar pipeline e publicar imagem correspondente com rollback; confirmar estado final.

## Contratos de integração

| Áreas | Contrato |
|---|---|
| Cliente / base | Marcar quantias com `sensitive-value`. A base remove o desfoque genérico que esconde contexto e oferece desfoque apenas às marcações. Cliente corrige sua escala de fonte no CSS específico. |
| Loja / base | Base oferece `.mobile-records` e `.desktop-records` se necessário; loja pode preferir classes próprias no CSS específico. Base controla tokens/família tipográfica. |
| Operador / base | Usar classes exclusivas no CSS operador; não alterar `globals.css`. Base mantém o operador separado da loja. |
| Todas / tema | `ThemeToggle` mantém a interface `className?`; passa a seletor explícito. Inicialização global fica no root layout, preservando chave `cmp-theme`. |

## Decisões de execução

- Trabalhar em branch do próprio projeto para preservar a localização solicitada pelo usuário.
- Usar tarefas independentes em paralelo, conforme `dispatching-parallel-agents`, com limites de escrita e revisão posterior; a base compartilhada fica com o coordenador.
- Não afirmar validação física ou aprovação Play Store a partir de build ou publicação web.

## Critérios de revisão

- Troca de cliente reinicia condições e visualizador; cliente com acordo/entrada não mostra saldo falso.
- Resumo mensal, lista e exportação mantêm o recorte correto, inclusive período sem pagamentos.
- Pix distingue consulta pausada, expiração e pagamento confirmado, sem marcar pagamento por conta própria.
- Rascunho preserva condições; etapa/documento ausente nunca aparece concluído.
- Texto grande não reduz valores; ocultar valores preserva contexto; tema funciona por entrada direta.
- Financeiro móvel mantém identificação e ação juntas; desktop mantém tabelas úteis.
- Falha de consulta não aparece como zero; formulários exibem retorno real e rótulos associados.
