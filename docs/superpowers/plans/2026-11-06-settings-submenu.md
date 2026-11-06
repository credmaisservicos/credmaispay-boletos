# Reorganização de Configurações

**Objetivo:** substituir a página única por um submenu com uma rota para cada seção.

**Arquitetura:** layout compartilhado, navegação responsiva e páginas servidor independentes. Reutilizar integralmente formulários, ações e permissões existentes. Feriados permanece disponível para consulta aos demais operadores.

**Stack:** Next.js 16.4, React 19, CSS existente, sem dependências novas.

## Restrições

- Preservar cores, tema claro, dados, regras financeiras e validações.
- Cada página administrativa mantém a autorização no servidor.
- Nenhuma migration, atualização de dependência ou publicação nesta etapa.
- Não criar nem executar testes automatizados sem solicitação; conferir compilação, lint, tipos e apresentação local.

## Etapas

- [x] Extrair as seções para rotas filhas, consultando somente os dados necessários à página.
- [x] Criar submenu agrupado, indicação da seção atual e visão geral.
- [x] Atualizar redirecionamentos, revalidação e links antigos.
- [x] Conferir lint, tipos, build e layout local em desktop e celular; revisar o diff.

## Resultado

16 seções com rotas próprias, incluindo Feriados. `pnpm.cmd lint`, `pnpm.cmd typecheck` e `pnpm.cmd build` concluídos com código 0. Revisão independente sem achados acionáveis. Prévia do build conferida em 1440px e 390px, sem excesso de largura. Formulários financeiros não foram enviados e a suíte de testes não foi executada.

A prévia no servidor de desenvolvimento já aberto apresentou erro nos contadores (objeto recebido onde era esperada uma Promise). A conferência visual usou um processo separado com o build atual, que renderizou corretamente sem alterar a implementação dos contadores.

## Revisão

Conferir acesso não administrador a Feriados, mensagens após salvar, links antigos com query/hash, preservação dos campos e ausência de rolagem horizontal.
