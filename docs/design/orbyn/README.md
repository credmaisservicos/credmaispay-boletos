# OrbynAdmin no sandbox

Base escolhida pelo usuário: [masondevx/orbynadmin](https://github.com/masondevx/orbynadmin), revisão `6c2796f7baf7330ca9f4e8260a92af59cb97070d`, licença [MIT](LICENSE).

## Referência e adaptação

O template fornece a composição de `src/app/(app)/layout.tsx`, `src/components/app-sidebar.tsx`, `app-header.tsx`, `page-header.tsx`, `ui/card.tsx` e os dashboards Overview/E-Commerce. A adaptação está em `src/components/orbyn/`, nas páginas iniciais de loja e operador e na área autenticada do cliente.

Preservamos o canvas branco, sidebar clara com borda e recuo, cabeçalho compacto, cartões arredondados, títulos escuros, menus agrupados e controles neutros. Temas escuro e alto contraste usam a preferência existente. Os ícones usam Lucide já instalado; não foi necessário adicionar Radix, Recharts ou o restante dos aplicativos demonstrativos do template.

As telas usam os loaders, Server Actions, regras de acesso, estados de falha e valores em centavos do CredCompras. Nenhum dado ou endpoint demonstrativo do Orbyn é conectado a pagamentos. Os números exibidos no modo de demonstração são os fixtures já identificados do CredCompras, com gravações bloqueadas.

## Cobertura

- Operador: nova moldura em todas as rotas atendidas pelo layout principal; dashboard de pendências adaptado ao Overview. Acesso funcional especializado preserva seu layout existente.
- Loja: nova moldura, busca, favoritos, navegação por módulos, unidade ativa e configurações; dashboard adaptado ao E-Commerce. Componentes específicos dos fluxos internos permanecem conectados aos contratos atuais.
- Cliente: nova moldura e home, sidebar no desktop e navegação inferior no celular; sessão, ocultação de valores e estados de indisponibilidade preservados.
- Rotas públicas, backend Go, fallback Next e banco não fazem parte desta mudança.

## Ambiente de revisão

Branch `sandbox/orbyn-three-panels-20261228`, baseada em `fed3cc87259d6b90b1fe3318762a04ecbac7a8ec`. Worktree remoto `/opt/credmais-sandbox/worktrees/orbyn-three-panels-20261228`. Não integrar em main nem promover a produção antes da avaliação visual solicitada pelo usuário.

O servidor de demonstração usa `next dev` em loopback, sem configuração pública de Supabase e com `ENABLE_PRODUCTION_DEMO_PREVIEW=true`. Não alterar o arquivo privado compartilhado para abrir a demonstração. A janela de manutenção de produção permanece intacta.

Validação: lint, tipos, testes Node e build no sandbox, um comando pesado por vez. Capturas pelo `scripts/visual-snapshots.mjs`, incluindo admin/loja em 1920 e 390 px e cliente também em 360 px. O relatório final registra os comandos e resultados realmente executados.

### Abrir a prévia

O serviço de revisão é `credmais-sandbox-review-orbyn`, na porta remota `127.0.0.1:3100`. Com o túnel abaixo ativo, abra um painel por vez no mesmo navegador, pois os painéis compartilham os cookies da demonstração:

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:3918:127.0.0.1:3100 credmais-sandbox-dev
```

- Administrador: `http://localhost:3918/previa?papel=operador`; o resumo novo fica em `/operador/caixa`.
- Loja: `http://localhost:3918/previa?papel=loja`.
- Cliente: `http://localhost:3918/cliente/demonstracao`.

Os hosts públicos `qa-*` não foram atualizados por esta tarefa. Esta prévia não homologa cobranças Asaas, envio de mensagens, câmera real nem sessões de produção.

### Evidências da revisão visual

- `scripts/visual-snapshots.mjs`: 30 imagens de 13 rotas; administrador e loja em 1920/390 px, cliente em 1920/390/360 px. Rotas: início dos três painéis, solicitações/clientes/financeiro/conta da loja, fila/financeiro/conta do administrador e pagamentos/compras/mais do cliente.
- Smoke test via CDP: 11 estados em 1440/390/360 px sem extrapolar o viewport e sem exceções JavaScript. Exercitou recolher/expandir menu, busca com foco e Escape, fechamento do menu móvel após navegar, favorito, tema escuro/claro e ocultação de valores.
- Duas revisões independentes do código; corrigidos fechamento do menu pelos favoritos, recuperação de registros recentes, alvos do tour e navegação da administração de unidades.
- Corrigidos no QA: notificações duplicadas na loja, largura do seletor de tema no celular e barra móvel do cliente no desktop. O perfil preserva a correção de largura dos campos; a conta fictícia usa uma data de demonstração explícita.
- Capturas e relatório do smoke test: `/opt/credmais-sandbox/artifacts/orbyn-three-panels-20261228/`.

### Verificação final no sandbox

`pnpm lint` passou. `node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test --test-concurrency=2 tests/*.test.mjs` passou em 2.030/2.030 testes, sem falhas, cancelamentos ou testes ignorados. `pnpm build` passou no TypeScript e gerou 334/334 rotas. O servidor de desenvolvimento ficou parado durante essas verificações e foi reiniciado ao final.

Logs: `/opt/credmais-sandbox/logs/orbyn-lint-verified.log`, `orbyn-tests-verified.log` e `orbyn-build-verified.log`. Nenhuma dependência ou versão foi alterada. Não foi necessário executar testes SQL, pois não há mudança de banco.
