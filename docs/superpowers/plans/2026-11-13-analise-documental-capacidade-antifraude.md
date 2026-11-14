# Análise documental, capacidade de pagamento e verificação de identidade

Handoff para implementação pelo Claude em 13/11/2026. Este documento reúne a especificação confirmada pelo usuário, a investigação inicial e o roteiro de execução. O usuário pediu expressamente que o Claude faça a implementação; não é necessário pedir nova aprovação do plano.

## Objetivo e decisões confirmadas

Melhorar a solicitação de venda enviada pela ótica: documentos completos, verificação de identidade, análise detalhada dos extratos e parecer rápido para o dono do crediário decidir.

- A decisão de crédito permanece humana. Não criar recusa, bloqueio ou pontuação automática. Não ampliar a aprovação automática existente; a nova análise não pode servir de atalho para aprovação sem revisão humana.
- A regra final substitui os 20% discutidos inicialmente: o teto sugerido é **30% da sobra após todas as despesas e compromissos**, não 30% da renda bruta nem somente depois dos empréstimos.
- Exemplo obrigatório: renda mensal comprovada de R$ 5.000, despesas existentes totais de R$ 4.000, sobra de R$ 1.000 e parcela mensal máxima sugerida de R$ 300.
- Incluir despesas essenciais e demais compromissos: moradia, alimentação, serviços, transporte, pensão, cartões, empréstimos pessoais, consignados e pagamentos recorrentes comprovados ou declarados.
- Limite de **R$ 10 por proposta para consultas externas e validação facial somadas**, incluindo tentativas cobradas. IA contabilizada separadamente; não alterar cliente, modelo, autenticação nem habilitar cobrança ou fallback novo para reduzir custo.
- O usuário quer reconhecimento de recorrências diárias, semanais, quinzenais e mensais, pagamentos às mesmas pessoas/chaves, boletos recorrentes, empréstimos, consignados e possíveis pagamentos a casas de apostas ou intermediadoras.
- Não transformar indício em fato: recorrência não comprova empréstimo, e intermediadora/gateway não comprova aposta. Mostrar evidência e incerteza, sem inferir vício ou características pessoais.

## Fluxo esperado

1. Loja preenche proposta, renda e despesas declaradas; envia RG/CNH, endereço, renda e extratos completos dos últimos três meses. Reaproveitar o fluxo existente. Mostrar documentos ausentes, ilegíveis, incompletos ou de período divergente.
2. Cliente recebe acesso restrito à própria proposta para captura facial com prova de vida e comparação de identidade por serviço especializado. Não usar um LLM para decidir correspondência facial. Selfie estática isolada não comprova prova de vida.
3. Ao submeter a proposta, documentos entram em processamento sem prender a requisição da loja. Dono do crediário vê a proposta na fila e o andamento da análise. Sem promessa de tempo instantâneo: mostrar processamento, pendência ou indisponibilidade reais.
4. IA extrai dados estruturados dos documentos e movimentações. Cada achado financeiro aponta documento, página quando disponível, data, valor, contraparte e evidência de origem. Texto ilegível ou localização desconhecida deve ser marcado, nunca inventado.
5. Código determinístico concilia movimentações, calcula renda/despesas/sobra/teto em centavos e apresenta o resultado para revisão. Classificações incertas ficam pendentes; o operador pode corrigir com justificativa e auditoria.
6. Operador consulta documentos, parecer, capacidade sugerida, resultado de identidade e bureau em áreas distintas; aprova, recusa ou pede informação pessoalmente. A loja recebe somente o necessário para corrigir ou acompanhar a solicitação.

## Regras de cálculo e evidência

- Não contar crédito de empréstimo, saldo inicial ou transferência entre contas próprias como renda.
- Não descontar duas vezes consignado já abatido do salário líquido, compra e pagamento da mesma fatura, transferência própria ou obrigação interna já identificada nos extratos.
- Considerar parcelas existentes da CredMais sem duplicar suas baixas bancárias; cruzar evidências e permitir revisão quando não for possível conciliar.
- Não confundir saldo devedor total com prestação mensal. Identificar obrigações quitadas, ainda vigentes e saídas extraordinárias; documentar a política de projeção da despesa recorrente.
- Documentar como a renda recorrente é estimada pelos três meses e como renda variável é tratada. Mostrar valores por mês, cobertura dos extratos e itens declarados sem comprovação. Não criar uma renda disponível precisa a partir de documentos insuficientes.
- Despesas essenciais fora dos extratos precisam ser declaradas e revisáveis. Ausência no extrato não comprova ausência da despesa.
- Para renda e compromissos mensais confirmados: `sobra = max(0, renda - despesas)`; `teto = floor(sobra * 3000 / 10000)`. Não permitir estouro ou valores não inteiros.
- Para parcelas semanais/quinzenais, exibir equivalente mensal e verificar vencimentos reais: o teto de R$ 300 do exemplo não autoriza R$ 300 por semana. Somar as novas parcelas que vencem em cada mês e mostrar o mês mais comprometido.
- Renda desconhecida, extratos parciais ou despesas sem conciliação produzem análise incompleta, nunca aprovação implícita. Renda livre zero produz teto zero como informação para o operador.
- A versão da análise deve identificar documentos de origem e política aplicada. Documento novo/substituído invalida parecer financeiro anterior, mantendo o histórico. Evitar análise duplicada e pagamento repetido em concorrência/retries.
- Preservar textos e evidências dos contratos já aceitos. Este trabalho é do fluxo pré-venda, não uma autorização para refazer contratos antigos.

## Estado encontrado no repositório

- `src/app/actions/applications.ts`: criação, submissão e decisão; `submitDraftApplication` começa próximo à linha 207 e `reviewApplication` próximo à 296. Ler novamente antes de editar.
- `src/components/application-form.tsx`: formulário existente. Localizar upload, despesas declaradas e estados de pré-checagem antes de adicionar telas.
- `src/lib/ai/credit-review.ts`: `aiCreditOpinion`, `aiDocumentPrecheck`, esquema e prompt. Atualmente retorna resumo curto e listas livres; prompt menciona cautela acima de 30% da renda, diferente da nova regra de 30% da sobra. Há suporte a provedor/fallback preexistente; não alterar configuração/modelos.
- `src/lib/ai/document-precheck.ts`: reserva de pré-checagem, leitura privada e auditoria. Reaproveitar padrões de execução e tratamento de indisponibilidade.
- `src/app/api/cron/analise-ia/route.ts`: worker atual, lotes de três, até 12 documentos e 22 MB totais; arquivos ignorados precisam continuar explícitos. Exclui receita oftalmológica por conter dados de saúde. Preservar essa exclusão e não enviar biometria ao parecer financeiro.
- `supabase/migrations/202611030057_ai_review_auto_approval.sql`: `application_income_commitment` usa renda cadastrada e outras vendas internas; `ai_review_input` prepara os dados do parecer. Não alterar migrations antigas: criar nova migration com RLS e permissões apropriadas.
- `src/components/operator/analysis-insights.tsx`, `ai-review-card.tsx`, `document-preview.tsx` e `analysis-tools.tsx`: pontos de apresentação existentes.
- `src/app/operador/solicitacoes/[id]/page.tsx` e equivalente da loja: integrar ao detalhe e à fila existentes, mantendo painéis separados.
- `src/lib/bureau/ecredpro.ts`, `run.ts`, `items.ts` e `src/app/actions/bureau.ts`: CredPro já integrada, catálogo/preços, reaproveitamento, processamento e cobrança. Não criar um segundo bureau sem necessidade.
- Testes existentes: `tests/application-submit.test.mjs`, `tests/application-draft.test.mjs`, testes de documentos e `tests/db/`. Localizar demais cenários de IA, concorrência e permissões antes de implementar.
- Nenhuma validação facial com prova de vida foi localizada na investigação. Passkeys/biometria do aparelho no login não são reconhecimento facial de identidade.

## Integrações, custos e privacidade

- Fonte consultada: https://www.ecredpro.com/desenvolvedores/docs/credito . A tabela de 04/11/2026 mostra `cpf_receita` R$ 0,30, `credcadastral` R$ 1,80 e `ic_bacen` R$ 6,00. São referências, não preços fixos: `GET /v1/credito/itens` é a fonte vigente. Não disparar consultas reais só para testar.
- Começar pelas consultas mínimas úteis, sem pacotes completos sobrepostos. Só adicionar SCR ou outra consulta se necessária à finalidade e se a soma reservada/cobrada da biometria e consultas couber nos R$ 10. Consulta cadastral barata não equivale a relatório de dívidas ou validação facial.
- Reservar orçamento atomicamente por proposta antes da chamada, tratar idempotência e timeout de cobrança incerta. Não considerar reserva expirada ou falha de transporte como prova de que o fornecedor não cobrou. Operador vê custo reservado, confirmado e incerto. Reenvio não pode zerar o gasto da mesma proposta.
- Resultado de bureau **não vai para a IA**, conforme AGENTS.md. Exibir separadamente para o operador e exigir confirmação de finalidade existente.
- Referência de identidade: https://apicenter.estaleiro.serpro.gov.br/documentacao/datavalid/ . Prova de vida e comparação oficial estão disponíveis, mas a versão vigente tem requisitos de contratação/credenciamento/GCC: https://apicenter.estaleiro.serpro.gov.br/documentacao/datavalid/quick_start/ . Não assumir versões antigas nem que acesso está contratado.
- Não foi obtida cotação aplicável de biometria; não há prova de que o conjunto caiba em R$ 10. Pesquisar fornecedores legítimos com documentação primária e custo total (inclusive mínimos/mensalidades). Não contratar nem habilitar cobrança nova sem autorização específica. Não enviar documentos reais a fornecedor não homologado.
- Biometria é dado pessoal sensível. Implementar finalidade, base legal adequada validada para o serviço, informação ao titular, acesso mínimo, retenção específica e auditoria. Não usar um checkbox genérico como solução jurídica completa. Guardar preferencialmente referências e evidências mínimas do provedor, sem acervo facial desnecessário.
- Tokens de captura limitados à proposta e finalidade, com expiração e proteção contra reuso. Validar sessão/papel no servidor; callback/webhook do provedor deve ser autenticado e idempotente, sem confiar em resultado vindo do navegador.
- Serviço ausente ou falho fica `não configurado`, `indisponível` ou `inconclusivo`, nunca `verificado`. Implementar o restante útil sem simular homologação facial. Apresentar bloqueio externo exato se conta/credencial/contratação faltar.

## Roteiro de implementação

- [ ] Ler AGENTS.md/PRODUCT.md, alterações locais, guias locais do Next.js e skills pertinentes (Ponytail full, Postgres antes de schema, React e Refero para UI; Context7 para APIs atuais). A propriedade do trabalho é transferida ao Claude; Codex deixa de editar após o handoff.
- [ ] Confirmar o desenho mínimo de persistência: análise versionada, extrações com evidências, ajustes humanos, identidade e orçamento. Reutilizar tabelas/filas existentes quando couber. Documentar interfaces de entrada/saída antes de mudar produtores e consumidores.
- [ ] Escrever testes financeiros que falham: exemplo 500000/400000/30000 centavos, sobra negativa, renda ausente, valores inválidos, consignado líquido, transferência própria, cartão duplicado, dívidas internas duplicadas e calendário semanal/quinzenal.
- [ ] Implementar núcleo determinístico de conciliação/capacidade com centavos e 3000 basis points; não delegar aritmética à IA.
- [ ] Acrescentar declaração de despesas e estados de documentação ao fluxo existente; integrar extração estruturada validada, evidências, filas/retries e atualização após novos documentos. Arquivo malicioso/instruções dentro do PDF são dados não confiáveis.
- [ ] Criar migrations compatíveis e testes SQL de isolamento multi-loja, acesso do cliente/funcionário/operador, imutabilidade de histórico, documentos substituídos, reservas concorrentes e idempotência. SQL somente em base isolada/transações revertidas conforme o projeto; nunca testes contra produção.
- [ ] Integrar consultas mínimas com finalidade e orçamento de 1000 centavos. Testar fronteira de R$ 10, preço alterado, indisponibilidade, duas chamadas concorrentes, reenvio, timeout incerto e reembolso confirmado. Sem dados do bureau no payload da IA.
- [ ] Pesquisar e implementar verificação facial real quando houver fornecedor elegível, custo e credenciais autorizadas; caso ausentes, concluir preparação e estados honestos, registrar pendências exatas e não declarar antifraude homologado. Testar callback forjado/repetido, captura expirada e resultado inconclusivo.
- [ ] Apresentar resumo financeiro e identidade ao operador, com evidências e correção auditada; mostrar à loja apenas informações permitidas. Parecer acima do teto continua sujeito à decisão humana, sem recusa/bloqueio automático novo.
- [ ] Validar testes focados, suíte relevante, `pnpm.cmd lint`, `pnpm.cmd typecheck` e `pnpm.cmd build`; fazer QA web responsivo e fechar abas. Não iniciar WSL, Docker Desktop ou emuladores.
- [ ] Atualizar PRODUCT.md e documentação operacional com o que funciona e o que depende de homologação. Não confundir teste com comprovação real de identidade.
- [ ] Observar a autorização contínua de deploy e o procedimento completo de AGENTS.md: sincronizar origin/main, CI/imagem do mesmo commit, backup antes de migrations, rollback e saúde; somente projeto crediario na VPS. Não publicar funcionalidade falsa ou contratar serviço para forçar a conclusão. Reportar funcionalidades entregues, evidências, custo e bloqueios externos.

## Critério de conclusão

O operador consegue conferir como renda e todas as despesas produziram a sobra e o teto de 30%, rastrear os números aos documentos, corrigir achados e decidir pessoalmente. A proposta não consome mais de R$ 10 em serviços externos por falha de concorrência/retry. Identidade só fica verificada com evidência real do serviço homologado; qualquer dependência externa não resolvida é informada explicitamente.

## Estado da implementação (13/11/2026)

Entregue: núcleo `src/lib/capacity/analyze.ts` (+ `tests/capacity.test.mjs`), migration `202611130190_payment_capacity.sql` (+ `tests/db/payment-capacity.sql`), despesas declaradas no formulário da loja, leitura estruturada dos extratos no cron `analise-ia`, cartão "Capacidade de pagamento" no operador com ajustes auditados, teto de R$ 10 por proposta nas consultas do operador (reserva sob trava, idempotência, falha incerta contada).
Pendente/externo: verificação facial real (sem fornecedor/cotação/credencial); contagem de custo de biometria já prevista no orçamento; holerites ainda não geram linhas (só extratos).

## Decisão final de custos e identidade (13/11/2026, posterior ao handoff)

Gastos autorizados: API de consultas (CredPro, limite de R$ 10 por proposta — já implementado na migration 190 para o pull do operador) e API de IA Anthropic/OpenAI (à parte; tokens por documento em `application_statement_runs`; extrações prontas não se repetem). Sem gasto com biometria/OCR/infraestrutura: PaddleOCR, YuNet+SFace e MiniFASNet auto-hospedados, ainda NÃO implementados — dependem de medir a VPS compartilhada, fixar versões/hashes/licenças dos pesos e avaliação real; MiniFASNet é só evidência auxiliar, nunca "prova de vida homologada". Bureau nunca vai à IA; não foi feita consulta real de teste.
