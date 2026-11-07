# Completar a experiência dos módulos restantes da loja

> **For agentic workers:** REQUIRED SUB-SKILL: executing-plans. Execução inline; revisão independente ao final. Deploy contínuo autorizado.

**Goal:** Ampliar a revisão para recompra, avaliações, mural, histórico, materiais, treinamento, divulgação, etiquetas, consulta de CPF, ajuda e novidades.
**Architecture:** Manter páginas no servidor, reutilizar paginação, erros recuperáveis, formulários pendentes e permissões existentes. Nenhuma migration ou dependência nova.
**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase e CSS atual.

## Restrições e validação

- Preservar cores, tema claro, autenticação, regras financeiras, decisões humanas e isolamento por loja.
- Não executar pagamentos, mensagens externas, consultas pagas ou alterações de dados reais na inspeção.
- Lint, tipos, build e inspeção de telas/interações em prévia; não adicionar nem executar suítes de testes.
- Banco e backup externo continuam pendentes do usuário. Não apresentar integrações como concluídas.
- Publicar o artefato CI do mesmo commit, com rollback e saúde confirmada.

## Task 1 — Recompra e avaliações

Files: `src/app/loja/{recompra,avaliacoes}/page.tsx`.

- [x] Recompra: busca por nome/telefone, situação quitado/em pagamento, ordenação, paginação e contagem da lista retornada; sem promessa de cobertura ilimitada da RPC.
- [x] Ofertas consultadas só para a página visível; erro independente, telefone brasileiro normalizado e ausência de telefone explicada.
- [x] Nova proposta e consulta rápida exigem capacidade de vender. Recompra continua apoio comercial, sem novo critério de crédito.
- [x] Avaliações: paginação no banco, filtro por nota e comentário, ordenação, distribuição e média de toda a loja calculadas por contagens exatas; erro de resumo independente da lista.
- [x] Cards mobile, estados vazio/sem resultados/erro e limpar filtros nas duas páginas.

## Task 2 — Mural e atividade

Files: `src/app/loja/{mural,historico}/page.tsx`; ações de mural em `wave2.ts` e `store-edits.ts`.

- [x] Mural: busca, meus/fixados, páginas no banco, contagem, normalização e recuperação de página inválida.
- [x] Editor com label, envio pendente, confirmação de exclusão e sucesso explícito; prévia bloqueia escrita.
- [x] Falhas de recados/autores independentes e permissões de autor/responsável preservadas.
- [x] Histórico: datas de Brasília, assunto com allowlist, página inteira/limitada, ordenação estável e recuperação de página inválida.
- [x] Links explícitos de proposta, falha de protocolos sinalizada, filtros mantidos e sem contagens falsas em erro.

## Task 3 — Materiais e divulgação

Files: `src/app/loja/{materiais,divulgacao,etiquetas}/page.tsx`; `etiquetas/price-tag-maker.tsx`.

- [x] Materiais: busca, formato, grupos, paginação da coleção limitada carregada e limite informado; erros separados de catálogo e dados da loja.
- [x] Não copiar link incompleto quando slug indisponível; QR usa endereço absoluto configurado. Atalhos claros para fichas, produtos e suporte.
- [x] Etiquetas: falha de taxas bloqueia cálculo; produtos indisponíveis não impedem criação manual com taxas válidas.
- [x] Formulário de etiquetas com labels associados, validação visível, limite de 24 informado, remoção individual e confirmação para limpar todas; não perder entrada inválida silenciosamente.

## Task 4 — Treinamento, consulta e ajuda

Files: `src/lib/store/training.ts`; `src/app/loja/treinamento/*`; `src/app/actions/wave3.ts`; `src/components/store/cpf-lookup.tsx`; `src/app/actions/store-tools.ts`; `src/app/loja/{consulta,ajuda,novidades}/page.tsx`; `src/components/help-page.tsx`.

- [x] Treinamento: progresso real, erro recuperável, atalhos por módulo, quiz com pendência e falha de salvamento; conclusão só após resposta persistida. Pontuação validada no servidor por respostas; demonstração não grava.
- [x] CPF: evitar resultado de outro documento durante edição ou consulta; recuperação de resposta nula; formulário com alvos claros e indicação de pendência; sem mudança na decisão de crédito.
- [x] Ajuda: não mostrar valores financeiros presumidos após falha, remover atalhos inexistentes e separar links conforme capacidade.
- [x] Novidades: atalhos em botões, agrupados por uso e filtrados pelas permissões.
- [x] CSS restrito aos novos módulos: espaçamento, foco, cards e controles mobile, sem alteração da paleta.

## Finalização

- [x] Revisão independente e correção de achados relevantes.
- [x] Lint, TypeScript, build e inspeção em 1440/390/320 px.
- [ ] Commit/main sincronizados e publicação conferida; recibo privado registra etapa de produção após o commit.
