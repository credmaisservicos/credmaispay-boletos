# Consultas de crédito e saldo — 30 melhorias

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Execução e publicação contínuas autorizadas pelo usuário e AGENTS.md.

**Goal:** Completar consultas, preços, histórico e recargas com estados confiáveis e uso confortável no celular.
**Architecture:** Reutilizar confirmação, envio pendente, filtros e paginação existentes. Consultar histórico por páginas com RLS; separar erros de saldo, catálogo e listas. Demonstração usa apenas fixtures e não aciona provedores.
**Tech Stack:** Next.js 16.4, React 19, TypeScript, Supabase e CSS atual.
**Spec:** Próximas 30 melhorias no painel da loja; organização, botões, espaçamento e funções, com cores mantidas e deploy automático.

## Global Constraints

- Manter preço em centavos, regras do birô, consentimento existente e autorização por papel/loja.
- Não alterar migrations, dependências, credenciais ou taxas.
- Não executar consultas pagas, recargas ou pagamentos reais; não adicionar nem executar testes automatizados.
- Publicar somente imagem CI do commit final com rollback e saúde confirmada.

## Review Focus

- Falha de leitura de saldo não equivale a saldo zero; ausência legítima de registro continua com saldo inicial zero.
- Falha de configurações do catálogo não permite calcular preço com taxa presumida.
- CPF/CNPJ incompatíveis não mantêm seleção invisível; consentimento é reconfirmado ao mudar documento.
- Páginas inválidas recuperam resultados; dois históricos preservam filtros e paginações independentes.
- Prévia não sincroniza catálogo nem consulta provedores; Pix sem configuração não promete geração ou crédito.

## Task 1 — Consulta e resultado (1–8)

Files: src/app/loja/consultas/{page,[id]/page}.tsx; src/components/bureau/consult-form.tsx; src/lib/bureau/run.ts; src/lib/preview/fixtures.ts; src/styles/store-lists.css.

- [x] 1. Cabeçalho com ações de preços, histórico e recarga conforme permissão.
- [x] 2. Saldo indisponível aparece como “—”, com erro e sem consulta/alerta baseados em zero fictício.
- [x] 3. Catálogo sinaliza falhas de itens/configurações e suspende preço desconhecido.
- [x] 4. Alerta de saldo com label, envio pendente e edição bloqueada quando valor desconhecido.
- [x] 5. Seletores de itens em cards com espaçamento e alvos de toque claros.
- [x] 6. Limpar seleção, remover itens incompatíveis ao mudar documento e reconfirmar consentimento.
- [x] 7. Respeitar limite existente de 15 itens, pacotes compatíveis e envio pendente; prévia não executa provedores.
- [x] 8. Últimas consultas e resultado com erros recuperáveis, sem vazio/404 falso em falha e com retorno ao histórico.

## Task 2 — Histórico e extrato (9–16)

Files: src/app/loja/consultas/historico/page.tsx; src/components/bureau/history.tsx; src/lib/bureau/store-filters.ts; src/styles/store-lists.css.

- [x] 9. Consultas paginadas no banco em 50 registros e contagem exata, substituindo limite fixo de 200.
- [x] 10. Extrato com paginação independente de 50 registros e contagem exata, substituindo limite fixo de 100.
- [x] 11. Normalizar e recuperar páginas fora da faixa, incluindo PGRST103.
- [x] 12. Filtrar consultas por situação e tipo de documento.
- [x] 13. Filtrar ambas as listas por datas de Brasília e avisar intervalo invertido.
- [x] 14. Filtrar extrato por recarga, consulta, estorno ou ajuste.
- [x] 15. Preservar filtros/páginas, oferecer limpar e distinguir falha de vazio/contexto sem resultados.
- [x] 16. Cards mobile com todas as colunas, custo líquido, estorno, situação e botão explícito Abrir.

## Task 3 — Preços (17–22)

Files: src/app/loja/consultas/precos/page.tsx; src/lib/bureau/store-filters.ts; src/styles/store-lists.css.

- [x] 17. Distinguir falha de catálogo, integração indisponível e catálogo vazio.
- [x] 18. Buscar por nome, código ou descrição do item.
- [x] 19. Filtrar itens de CPF ou CNPJ.
- [x] 20. Filtrar por grupo de consulta.
- [x] 21. Ordenar por preço ou nome, com quantidade e limpar filtros.
- [x] 22. Exibir preço e descrição em cards mobile, contexto de atualização e atalhos conforme permissão.

## Task 4 — Recargas (23–30)

Files: src/app/loja/consultas/recarga/page.tsx; src/lib/bureau/store-filters.ts; src/styles/store-lists.css.

- [x] 23. Tratar erro do saldo independentemente das recargas.
- [x] 24. Explicar configuração bancária pendente e bloquear geração indisponível, sem expor credenciais.
- [x] 25. Formulário com limites visíveis, label e envio pendente.
- [x] 26. Buscar Pix válidos separadamente do histórico, com quantidade, validade e atualização manual.
- [x] 27. Falhas de lista/Pix ativos mostram recuperação, não falso vazio.
- [x] 28. Histórico com 25 registros por página, total exato e recuperação de página inválida.
- [x] 29. Distinguir pago, aguardando, expirado e Pix não gerado, sem classificar todos como expirados.
- [x] 30. Cards mobile e atalhos de formulário, Pix e histórico; explicar crédito somente após confirmação.

## Finalização

- [x] Revisão independente do diff, conforme executing-plans.
- [x] Lint, tipos, build e inspeção em 1440/390/320 px, sem mutações reais.
- [ ] Sincronizar origin/main, CI do commit final, deploy e saúde.
