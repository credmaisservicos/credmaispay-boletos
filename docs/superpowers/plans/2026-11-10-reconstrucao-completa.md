# Reconstrução completa: visual e funcionamento dos módulos

> Execução autorizada pelo usuário em 10/11/2026: aplicar o design até ficar igual ou próximo do exemplo e entregar todos os módulos prontos e funcionais. Execução nesta sessão, com auditorias e correções independentes em paralelo e integração pelo agente principal.

**Objetivo:** aproximar toda a aplicação da identidade aprovada e corrigir os problemas concretos encontrados nos fluxos existentes.

**Arquitetura:** reutilizar páginas, componentes, consultas e ações atuais. A identidade compartilhada permanece em `src/styles/mono.css`; mudanças de banco entram em migrations com RLS. Não adicionar provedor financeiro, dependência ou abstração sem necessidade.

**Stack:** Next.js 16.4, React 19, TypeScript, Tailwind 4, Supabase/Postgres, pnpm.

**Referências:** `AGENTS.md`, `PRODUCT.md`, `2026-11-10-redesign-continuacao.md` e `.superpowers/brainstorm/800-1794283753/content/identidade-mono.html`.

## Referência visual fixa

| Decisão | Fonte e papel |
| --- | --- |
| Branco como base, preto em ações e estado atual | Mockup aprovado; temas alternativos preservam contraste e hierarquia |
| Geist, números tabulares e títulos compactos | Mockup e componentes atuais |
| Grade contínua e divisórias finas | Mockup; eliminar molduras e fundos de cartões que reaparecem por especificidade CSS |
| Botões em pílula, ícone circular no lado da ação | Mockup; preservar rótulos, foco e estados pendentes |
| Textura/contorno na segunda série, vermelho em atraso/recusa | Mockup; não transformar toda situação em cor decorativa |
| Cliente: bilhete de parcela e carnê em casas | Mockup; usar dados reais ou demonstração explicitamente identificada |

Sem nova exploração de identidade. O Refero remoto retorna `NO_SUBSCRIPTION`; a referência aprovada e os guias locais de tipografia, formulários e QA são as fontes de implementação.

## Restrições de execução

- Preservar as alterações locais preexistentes, autenticação, papéis, RLS, centavos, auditoria e tratamento de erros.
- Não emitir, cobrar, transferir ou decidir crédito em testes visuais. Usar a prévia identificada e testes isolados.
- Asaas real exige conta, credenciais e webhook homologados. Ausência de configuração deve aparecer como indisponibilidade, nunca sucesso ou emissão fictícia.
- Sem Docker/WSL/emuladores locais. VPS apenas projeto `crediario`.
- Publicação já autorizada: sincronizar `origin/main`, gerar imagem pelo Actions, usar o artefato do mesmo commit, preservar rollback e verificar saúde.

## Lotes e critérios de aceite

### 1. Inventário e evidência visual

- [x] Auditar operador, loja, cliente/portais e rua separadamente.
- [x] Inventariar páginas e abrir módulos estáticos e amostra das rotas de detalhe na prévia.
- [x] Registrar screenshots, erros reais, diferenças do mockup e limitações de acesso.

### 2. Camada visual compartilhada

- [x] Alinhar rótulos implícitos e largura dos textareas; nove combinações de tema e largura verificadas.
- [x] Corrigir a cascata que restaura cartões no tema escuro e rotas locais.
- [x] Uniformizar navegação, ações, tabelas, filtros, estados vazios/erro e formulários.
- [x] Comparar os painéis iniciais com a grade do mockup; reorganizar os mesmos dados quando CSS não bastar.
- [x] Conferir desktop, 390/320 px, temas, teclado e movimento reduzido.

### 3. Operador: informação financeira e gráficos confiáveis

- [x] Gráfico representar valores negativos sem truncamento e funil preservar movimento de etapas posteriores.
- [x] Erros de resumo financeiro não exibirem zeros ou “nada em aberto”.
- [x] Falha ao consultar bloqueio da loja aparecer como desconhecido.
- [x] Corrigir ordenação e acessibilidade dos gráficos de horários.

### 4. Loja: histórico e filtros completos

- [x] Busca de repasses propagar falhas e não omitir correspondências por tetos silenciosos.
- [x] Histórico de repasses paginado no banco, com total e exportação coerentes.
- [x] Pós-venda buscar cliente; indicadores diários sem links que prometam filtro inexistente.
- [x] Notificações filtrarem por tipo e preservarem contexto na paginação e ações.
- [x] Atalho ao cliente nas consultas somente com vínculo autorizado.

### 5. Cliente, portais e rua

- [x] Mensagens de cobrança corresponderem ao estado real disponível.
- [x] Totais do portal incluírem entrada pendente e apresentarem acordo de forma coerente.
- [x] Carnê em casas no detalhe; menu da rua indicar a seção ativa.
- [x] Preservar dados e contexto nos formulários após erro recuperável.

### 6. Banco e integrações: concluir dependências comprovadas

- [x] Revisar migrations necessárias: autorização Pix de acordo no portal, `has_boleto_charge`, telefone da agenda, IDs de loja nos indicadores, paginação de conciliação e membros ativos.
- [x] Implementar somente mudanças necessárias, com políticas e testes de isolamento, revisão independente e backup antes de aplicação.
- [x] Conferir disponibilidade da configuração financeira sem expor segredos.
- [x] Entregar com financeiro desativado, conforme decisão explícita do usuário em 10/11/2026. A homologação real do Asaas fica para etapa futura, após configuração e validação de conta, credenciais e webhook; não é declarada concluída.

### 7. Validação e entrega

- [x] Revisar diffs integrados; testar limites, erros, papéis e acesso entre lojas nas mudanças funcionais.
- [x] Lint, tipos, testes e build.
- [x] QA visual por módulo e fluxos alterados; nenhum P0/P1/P2 conhecido sem correção ou bloqueio explícito.
- [x] Publicar artefato do commit validado e conferir versão, saúde e acessos.

## Pontos de revisão

1. Erro de consulta nunca vira total zero ou lista vazia bem-sucedida.
2. Filtros e paginação preservam o conjunto real, contexto e isolamento por loja.
3. Menus não substituem autorização de páginas, ações e rotas.
4. Aparência não oculta indisponibilidade de pagamento, configuração ou homologação.
5. Formulários mantêm valores após falha; teclado, toque e temas continuam utilizáveis.

## Estado inicial

Primeiro lote `debcea8`: formulário compartilhado validado; 221 testes, lint, tipos e build passaram. Publicado pelo artefato do Actions, rollback preservado, aplicação saudável e acessos HTTP 200.

Lote integrado: 325 testes Node passaram, lint, tipos e build passaram. Migrations146/147/148 e regressões SQL passaram juntas em `BEGIN ISOLATION LEVEL REPEATABLE READ` com `ROLLBACK`; nenhum dado de QA ou mudança de schema persistiu nesse teste. Backup `pg_dumpall` preservado em `/opt/crediario-boletos/backups/design-20261110/pre-migrations-146-148.sql`.

Inventário visual: 129 páginas estáticas de loja/operador, 13 tipos de detalhes amostrados e páginas estáticas do cliente. A prévia foi reiniciada após detectar HTML de ação antigo durante atualização dos componentes; a conferência final de transporte confirmou preservação dos dados e recuperação após falhas.

## Entrega aceita com financeiro desativado

Decisão do usuário em 10/11/2026: “Concluir o sistema com o financeiro desativado por enquanto”. Essa decisão retira a homologação financeira real do aceite desta entrega; não altera as exigências de segurança nem autoriza simulação de pagamentos.

Aplicação publicada: `b02cfb691feca697e209da4af80c7ff66b83b5ae`, imagem `sha256:aa0ebbc84da29607ff57ac97b1c66bd7b8875e7d131611b78f737afd5850f7ae`. CI concluído com sucesso; 326 testes Node, lint, tipos e build validados no lote final. Saúde `healthy` e smoke 38/38 confirmados após publicação. Rollback preservado em `crediario-boletos:rollback-20261110-b02cfb6`.

Conferência após a decisão: `ASAAS_ENABLED` desativado e chave de API ausente. Nenhuma mudança de configuração necessária para o modo solicitado. Evidências e limites: `docs/qa/2026-11-10-reconstrucao-completa.md`.
