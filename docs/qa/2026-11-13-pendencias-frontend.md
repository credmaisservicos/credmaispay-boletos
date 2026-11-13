# Pendências da auditoria de frontend (13/11/2026)

Fecha as três pendências de `2026-11-13-auditoria-frontend.md`. Commit publicado: `6e70158a5155e5405ff0978badfbc0123aef5e72` (CI `43437564500`: SQL, lint, tipos, 470 testes Node e build aprovados). Migration nova: `202611130187_operator_advance_queue.sql`.

Deploy: artefato do mesmo commit (release rascunho, porque a cota de artefatos do GitHub estourou; SHA-256 `d25fb2141a2fa9591e426f75b4ef8750bd358a186e12d32a656d8ffb563edcbf`, igual ao registrado pelo CI e conferido na VPS). Backup `pg_dumpall` prévio validado (`/root/crediario-backups/before-advq187-*.sql.gz`), migration aplicada com `psql -v ON_ERROR_STOP=1 --single-transaction` como `postgres` (função `SECURITY INVOKER`, anônimo sem execução: chamada anônima devolve 42501). Rollback de imagem: `crediario-boletos:rollback-advq187-76fbc3b`. Aplicação `healthy`, sem reinícios, imagem em execução igual à do artefato (`sha256:9cc29f7e…`). Smoke pós-deploy 38/38.

## 1. Antecipações a aprovar (fila truncada em 200)

Causa: a página lia no máximo 200 antecipações e paginava só esses 200 em memória; a contagem e os totais eram os do recorte.

Correção no banco e na página: `public.operator_advance_queue(p_page, p_size)` devolve a página (seis cards, ordem `created_at, id`), a contagem real e os totais (venda, comissão, valor da loja, mais antiga), com a página limitada à última existente. É `SECURITY INVOKER` e exige operador; a RLS de `store_payouts` continua valendo. A página de repasses chama a função pelo helper `loadAdvanceQueue` (resposta incompleta vira erro, nunca fila vazia; falha mostra "—", não zeros). Papel financeiro, bloqueio em sandbox, conta de recebimento ausente e a Server Action de aprovação não mudaram. A fila é por página; o estado já aprovado por outra pessoa some na página seguinte e a página é recalculada.

Provas:
- `tests/db/operator-advance-queue.sql` (roda no CI): 205 antecipações aguardando, 200 antigas de loja sem conta; totais exatos, página 34 e 35, o item 205 (de outra loja) alcançável, união das 35 páginas = 205 ids sem repetição, resultado estável, usuário de loja recusado, anônimo sem execução.
- `tests/store-payouts.test.mjs`: mesmo cenário sobre o loader e a prévia (página 1000000 vira a 35, item 201 a 205 presentes).

## 2. Busca de clientes na demonstração em 390 px

Causa: `@media (max-width: 760px)` em `operator-bento.css` dava `flex: 1; min-width: 0` ao `.ob-search`; na demonstração a regra de mono.css troca o formulário `method="get"` por flex em linha, e o campo encolhia ao ícone (caixa de entrada chegou a 33 px). O mesmo defeito existia em produção na caixa de entrada. Correção: o pill mantém largura de digitação (`flex: 1 1 min(240px, 100%)`), a busca em grid (`cl-search`, `qb-search`) continua grid na demonstração e a Fila de análise deixou de aninhar o filtro dentro do pill (em produção o campo media 0 px).

Prova (`tests/e2e/34-busca-previa.mjs`, Edge headless, 8 telas de busca da loja e do operador × 320/390/768/1440 px × nome, CPF e protocolo = 96 buscas): largura efetiva do campo ≥ 96 px, o texto digitado entra no campo e Enter busca por GET: 0 falhas. Com `PROD_FORM=1` o formulário recebe a marcação de produção (POST, sem `method=get`) antes da medição: 96 buscas, 0 falhas. Limite: o servidor da prévia sempre marca o modo demonstração e um formulário de produção real exige Supabase, então nesse modo não se aperta Enter; a selagem do termo na URL segue coberta por `tests/frontend-audit-regressions.test.mjs`. Observação não alterada: a busca da caixa de entrada do operador (`/operador/caixa?q=`) é GET simples, como antes.

## 3. QA visual e funcional do cliente e do upload QR

Rotas e componentes reais, CSS real; endpoints respondidos por mocks controlados (CDP `Fetch`); para `/enviar/[token]` e `/entrar/verificar` o servidor rodou contra um Supabase de mentira (`tests/e2e/_mock-supabase.mjs`, dados fictícios, nada gravado). Nenhuma cobrança, repasse, aceite, mensagem ou e-mail real.

- `tests/e2e/35-cliente-fluxos.mjs` (66 verificações): login por código e link (503, 429, rede, envio repetido bloqueado, CPF preservado), link do WhatsApp (429 e 503 mantêm o link, expirado troca o botão pelo caminho de volta, sucesso sai da página), atendimento (arquivo de 11 MB recusado sem requisição, erro de rede e recusa do servidor preservam texto, assunto, compra e arquivo, botão liberado; 320/390/768/1440), instalação (convite, dispensa, nova tentativa, folha do iPhone).
- `tests/e2e/36-cliente-telas.mjs`: 18 telas do cliente × 320/390/768/1440 e zoom 200% (720 px): sem erro de JavaScript, sem rolagem horizontal, controles ≥ 24 px e dentro da página, foco de teclado visível nos primeiros controles (390 e 1440), contraste 4,5:1 (3:1 texto grande). `/cliente/indique` redireciona para Mais por regra do produto e ficou de fora.
- `tests/e2e/37-upload-qr-2fa.mjs` (49 verificações): link vencido, checklist incompleto e completo, arquivo grande, tipo inválido, rede, repetição após falha, reenvio do mesmo documento, `?pedidos=` (só os pedidos, sem checklist, "Pronto" só depois do último), teclado (Tab chega ao controle real, anel de foco, Enter e Espaço abrem o seletor), 320/390/768/1440 e 200%, e 2FA (troca de canal bloqueada enquanto o código é pedido, um único desafio, código errado mantém o formulário).

Regressões reais achadas e corrigidas:
- Instalação no iPhone: a folha não recebia foco nem fechava com Escape (agora foco dentro, Tab preso, Escape fecha e devolve o foco).
- Upload QR: o input ficava `disabled` durante o envio e o teclado perdia o foco; agora usa `aria-disabled`, com aviso se uma foto for escolhida durante outro envio (achado da revisão independente). A linha de documento estourava em 320 px (agora quebra).
- Entrada e 2FA: o cartão passava da tela em 320 px (`min-width: 0`, `box-sizing`); rodapé das telas de entrada com 2,35:1 (cor da tela escura antiga) agora usa `--muted`.
- Contraste: aviso de foto escura 4,36:1 e abas inativas de Compras 3,51:1 corrigidos.

Limites reais:
- A versão final do upload (aviso durante envio) foi revalidada por lint, tipos e testes Node, mas a suíte 37 não foi repetida depois dessa última alteração de texto.
- Contraste medido só em texto sem imagem ou degradê (o resto não é medido). Nenhum leitor de tela foi usado.
- Em desenvolvimento o React Strict Mode executa o efeito do link do WhatsApp duas vezes; o teste neutraliza a primeira limpeza da barra de endereço para reproduzir a execução única de produção.
- Não foram usados celular real, câmera real nem seletor nativo de arquivo do sistema.
- Os testes de navegador exigem servidor local e não rodam no CI. Procedimento: `ENABLE_PRODUCTION_DEMO_PREVIEW=true pnpm dev -p 3107` para 34, 35 e 36; para 37, `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54999 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=qa pnpm dev -p 3108`. Navegador: Edge ou `CHROME_PATH`.
- Servidores de desenvolvimento e navegadores de teste foram encerrados ao final.
