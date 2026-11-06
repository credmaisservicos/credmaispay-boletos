# Fluidez dos aplicativos

> Execução: tarefas independentes com `dispatching-parallel-agents`, revisão e integração pelo coordenador.

**Objetivo:** reduzir espera ao navegar e trabalho recorrente desnecessário no cliente e na loja.
**Base:** `53a586164ae116e581b65188d01a138786378fc2`.
**Arquitetura:** preservar Server Components, autenticação e RLS; deduplicar leituras somente dentro da requisição; transmitir indicadores acessórios sem bloquear conteúdo; agrupar atualizações e pausar polling quando a tela não puder ser usada.
**Stack:** Next 16.4.3, React 19, TypeScript, Supabase, pnpm.

## Restrições

- Preservar cores, tema claro por padrão, conteúdo, permissões e regras financeiras.
- Sem dependências novas, cache persistente de saldos ou alterações de banco nesta rodada.
- Verificações de pagamento permanecem reais. Retorno ao app ou à conexão deve retomar a leitura.
- Não reduzir consultas de segurança/MFA para acelerar a interface.
- Não medir dados fictícios como se fossem tráfego autenticado real. Registrar limites das medições.
- Publicação previamente autorizada: CI gera imagem do commit exato, servidor recebe artefato com integridade conferida e rollback.

## Evidências iniciais

- Entradas públicas em produção: aproximadamente 145–186 ms até a resposta; não mede as telas autenticadas.
- Amostra de servidor: app 0,05% CPU, 91 MiB/512 MiB; banco 5,77% CPU. Transporte interno Supabase já configurado.
- Cliente: shell aguarda consulta de visão geral e duas leituras só para o indicador de avisos. Início/Avisos repetem essas leituras.
- Loja/operador: shell aguarda consultas de contadores. Solicitações hidrata relações antes de paginar; painel consulta financeiro mesmo quando não o exibe.
- Atualização recorrente: realtime pode renovar duas vezes pela mesma ação; venda 5 s; birô 4 s com chamadas que podem durar 25 s; upload 3 s. Sem pausas/travas suficientes.

## Tarefas

- [x] Capturar referência com build de produção local e dados fictícios: recursos, bytes, navegação e console.
- [x] Cliente: loaders request-local para avisos, Suspense para indicadores/extras, filtro de histórico local com URL e retorno preservados; paralelizar apenas leituras independentes seguras.
- [x] Atualizações: agrupar eventos realtime; pausar oculto/offline e retomar uma vez; impedir sobreposição no birô/upload; carregar encoder QR quando usado.
- [x] Loja: não consultar repasses para perfil sem financeiro; paralelizar leituras independentes e hidratar relações apenas da página quando o filtro permitir.
- [x] Base: contadores chegam por Suspense, conteúdo preserva guardas; aviso de mensalidade deixa de bloquear a página.
- [x] Executar verificações focadas que cubram chamadas concorrentes, visibilidade/conexão, limites de acesso e resultados preservados; lint, tipos, build e revisão independente.
- [ ] Comparar a referência com os mesmos dados/configuração; publicar pelo pipeline existente e confirmar serviço saudável.

## Divisão de arquivos

- Cliente: `src/app/cliente/**`, `src/lib/customer/session.ts`, testes específicos de cliente.
- Atualizações: `realtime-refresh`, `auto-refresh`, `bureau/poller`, `phone-upload-panel`, `billing/pix-qr`, helpers/testes exclusivos desses fluxos. Não editar `PixPoll` sem coordenar com cliente.
- Loja: `src/app/loja/page.tsx`, `src/app/loja/solicitacoes/page.tsx`, testes específicos da loja.
- Coordenador: `app-shell`, layouts loja/operador, contador de navegação e integração; medição, build e publicação.

## Revisão

- Sem sessão/papel correto, rotas e ações continuam recusando acesso.
- Falha em indicador opcional não transforma erro em saldo zero nem derruba o conteúdo principal.
- Volta ao aplicativo, conexão restaurada, erro de rede e desmontagem não multiplicam timers.
- Filtro preserva dados, URL, voltar/avançar e meses vazios.
- Horários/expiração/aceite/código e autorização continuam obedecendo às regras existentes.
