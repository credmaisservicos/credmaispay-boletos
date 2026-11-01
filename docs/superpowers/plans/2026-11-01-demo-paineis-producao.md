# Demonstração dos painéis na produção

> **Para agentes executores:** use `superpowers:executing-plans` e implemente cada tarefa em ordem. O parceiro já pediu execução inline; não delegue.

**Objetivo:** disponibilizar no domínio principal os painéis demonstrativos da loja e do operador, com clientes e operações fictícios, sem tocar nos dados reais nem executar operações financeiras.

**Arquitetura:** reaproveitar as fixtures em memória e o cliente de prévia somente leitura. Uma variável de ambiente desligada por padrão habilita a entrada de demonstração; um cookie de papel escolhe loja ou operador. O proxy bloqueia mutações no modo demo e os componentes que usam Supabase diretamente não recebem cliente nesse modo.

**Stack:** Next.js 16.4.3, Supabase SSR, TypeScript, Node.js `node:test`, proxy do Next.

**Especificação:** decisão do usuário: domínio principal, dados fictícios identificados; instruções de `AGENTS.md`, `PRODUCT.md` e `docs/SETUP.md`.

## Restrições globais

- `ENABLE_PRODUCTION_DEMO_PREVIEW` fica desligada por padrão e é configurada somente no servidor.
- A demonstração usa apenas `src/lib/preview/fixtures.ts`; não cria usuários, clientes, documentos ou solicitações no Supabase/Postgres.
- Ações de servidor, APIs e componentes de navegador não podem gravar, consultar serviços externos, enviar mensagens, emitir boletos nem repassar dinheiro durante a demo.
- O acesso real continua autenticado por Supabase, validado por `requireRole()` e protegido por RLS.
- Mostrar aviso persistente de demonstração com dados fictícios e informar que ações financeiras estão desativadas.
- Não publicar mudanças de VPS, DNS ou banco até a versão estar compilada, validada e separada das alterações locais não relacionadas.
- Preservar as mudanças já existentes no checkout; não incluir arquivos de outras tarefas no release da demo.

## Foco de revisão

1. Flag desligada: produção não mostra atalhos nem aceita cookies que ativem a prévia.
2. Papel inválido ou adulterado: nunca concede a visão de operador; no máximo retorna ao acesso da loja fictícia.
3. Papel de loja: não enxerga linhas das outras lojas fictícias; operador só enxerga fixtures, nunca linhas reais.
4. Requisição de mutação no modo demo: termina antes de Server Actions, API ou integrações externas.
5. Sessão Supabase real já aberta no navegador: a demo não usa o cliente de navegador nem altera dados reais.

---

### Tarefa 1: Política e sessão da demonstração

**Arquivos:**
- Modificar: `src/lib/preview/client.ts`
- Modificar: `src/lib/auth/access.ts`
- Modificar: `src/app/previa/route.ts`
- Modificar: `src/proxy.ts`
- Criar: `src/lib/preview/policy.ts`
- Criar: `tests/preview-policy.test.mjs`

**Interfaces:** `isPreviewAvailable()` decide se a entrada pode aparecer; `shouldUsePreview({ nodeEnv, supabaseConfigured, demoEnabled, role })` decide se a requisição usa fixtures. `isPreviewMode()` passa a ser assíncrona e usa essa política. `/previa?papel=loja|funcionario|operador` inicia uma sessão demonstrativa; `/previa?sair=1` remove seus cookies.

- [ ] Escrever testes da política: prévia local sem Supabase; produção com flag desligada; produção com flag ligada e papel válido; papel inválido.
- [ ] Testar uma função pura de método HTTP: somente `GET`, `HEAD` e `OPTIONS` são seguros em sessão demo.
- [ ] Rodar `pnpm test` e confirmar o caso de produção sem flag não habilita preview.
- [ ] Implementar seleção de papel por cookie `HttpOnly`, `SameSite=Lax`, `Secure` em produção; manter o fluxo local atual.
- [ ] Incluir o papel `operador` na rota de entrada; manter cada host de painel capaz de criar sua própria sessão demonstrativa.
- [ ] No proxy, responder `403` a `POST`, `PUT`, `PATCH` e `DELETE` quando o cookie de demo está ativo; não encaminhar essas requisições para Server Actions, APIs ou Supabase.
- [ ] Rodar `pnpm test` e `pnpm typecheck`.

### Tarefa 2: Isolamento do cliente e interface

**Arquivos:**
- Modificar: `src/lib/supabase/client.ts`
- Modificar: `src/components/application-form.tsx`, `src/components/phone-upload-panel.tsx`, `src/components/two-factor-settings.tsx`, `src/components/operator/material-upload.tsx` e `src/components/realtime-refresh.tsx`.
- Modificar: `src/app/entrar/login-form.tsx`, `src/app/recuperar-senha/recover-form.tsx`, `src/app/entrar/verificar/verify-form.tsx`, `src/components/set-password-form.tsx` e `src/app/c/[token]/contract-form.tsx` para encerrar sem tentar usar Supabase quando o marcador demo estiver ativo.
- Modificar: `src/app/entrar/page.tsx`
- Modificar: `src/components/preview-strip.tsx`
- Modificar: `src/app/previa/route.ts` se a limpeza de sessão exigir ajuste de navegação.

**Interfaces:** a sessão de preview terá um marcador de navegador separado do cookie `HttpOnly`; `createSupabaseBrowserClient()` retorna `null` na demo. Os componentes que dependem do cliente exibem indisponibilidade clara e não tentam upload, MFA ou conexão Realtime.

- [ ] Testar que o marcador impede a criação do cliente Supabase de navegador no modo demo.
- [ ] Mostrar os atalhos de loja e operador somente em desenvolvimento sem Supabase ou quando `ENABLE_PRODUCTION_DEMO_PREVIEW=true`.
- [ ] Em produção, apontar cada atalho ao host configurado correspondente (`STORE_HOST` ou `ADMIN_HOST`) e abrir a rota `/previa` com o papel correto.
- [ ] Marcar os painéis com “DEMONSTRAÇÃO — dados fictícios; gravações e operações financeiras desativadas” e incluir saída da demo.
- [ ] Verificar manualmente que a loja mostra os 8 clientes e 2 vendas fictícias e que o operador vê a fila e as 3 lojas de exemplo.
- [ ] Rodar `pnpm exec eslint` nos arquivos alterados e `pnpm typecheck`.

### Tarefa 3: Publicação e verificação de produção

**Arquivos:**
- Modificar: `.env.example`, `README.md` e `docs/SETUP.md`.
- Release: somente os arquivos desta funcionalidade e dependências estritamente necessárias.

- [ ] Documentar `ENABLE_PRODUCTION_DEMO_PREVIEW=false` como padrão, procedimento de habilitação, hosts de entrada e rollback pela remoção da flag.
- [ ] Conferir que o workflow de build/lint/typecheck está verde e que o container foi gerado pelo GitHub Actions, sem compilar na VPS.
- [ ] Conferir os hosts de produção configurados e que os links de cada papel iniciam a sessão no host de destino.
- [ ] Fazer build de produção local com demo habilitada; verificar entrada, painéis, aviso fictício, isolamento entre lojas e bloqueio de `POST` sem usar dados reais.
- [ ] Ativar a flag no servidor e publicar a imagem pelo procedimento existente em `docs/SETUP.md`; não executar migrations.
- [ ] Abrir os dois hosts de produção e confirmar o banner, os dados esperados, a ausência de erros e o bloqueio de gravações.
- [ ] Reverter removendo a flag e reiniciando o app se qualquer verificação falhar.

---

## Autorrevisão

- A escolha do domínio principal está coberta sem inserir fixtures no banco real.
- O isolamento do papel, das mutações de servidor e do cliente Supabase de navegador está coberto antes da publicação.
- O teste unitário cobre a política de habilitação; as verificações restantes são manuais porque dependem da sessão e do host de produção.
- A publicação depende de uma pipeline verde; o checkout atual contém alterações locais fora deste escopo e elas não devem entrar no release.
- Suposição explícita: os acessos de demonstração são visíveis para quem abrir a tela de entrada, mas mostram somente dados fictícios e são somente leitura.
