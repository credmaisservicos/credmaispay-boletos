# Análise do sistema: facilitar o uso em grande porte (26/11/2026)

Premissa do dono do produto: **nenhuma funcionalidade ou página será removida.** O objetivo é que tudo que existe fique fácil de achar, entender e usar, para a loja, o operador e o cliente, mesmo com milhares de lojas.

Fonte: leitura do código deste worktree, do `PRODUCT.md` e da auditoria de `docs/audit/`. Nada foi executado (sem build, servidor ou navegador). Itens marcados como "suposição" precisam ser vistos no app.

## 1. Resumo

O sistema é completo e o núcleo é sólido (dinheiro em centavos, isolamento por loja, cobrança sem duplicidade, decisão humana). A dificuldade de uso vem de quatro coisas, todas corrigíveis sem tirar nada:

1. **Muitos destinos com o mesmo peso.** A loja vê ~24 itens de menu e o operador 23 itens com ~60 abas, sem favoritos, sem "recentes" e com busca que não acha vendas nem boletos.
2. **Linguagem inconsistente.** "Repasse" significa duas direções opostas; o mesmo dinheiro tem quatro nomes; `/consulta` e `/consultas` são coisas diferentes com nomes quase iguais.
3. **Status que não dizem quem age.** Só "Falta informação (sua vez)" diz de quem é a vez.
4. **Atrito nos formulários e no retorno ao usuário.** Campos sem máscara, dinheiro em `type="number"`, botões sem "Salvando…", links públicos sem tela de carregamento.

Há também pontos técnicos que, ao crescer, fazem telas mostrarem dados incompletos sem avisar. Para o usuário isso é uma dificuldade de uso grave: o número na tela fica errado (seção 9).

## 2. Números atuais

| Item | Quantidade |
| --- | --- |
| Páginas | ~220 (loja ~60, operador ~100, cliente ~20, públicas e `/rua`) |
| Rotas de API | ~80 (9 crons, 2 webhooks) |
| Migrations / tabelas / funções SQL | 268 / 177 / 836 |
| Testes | 170 arquivos Node (~996 casos), 77 SQL, 52 e2e; nenhum de carga |
| Menu | loja ~24 itens (~40 destinos); operador 23 itens (~60 abas); cliente 4 abas, a aba "Conta" leva a ~15 destinos |

## 3. Pontos bons (base para construir)

**Encontrar e se orientar**
- Mapa único da loja (`src/lib/store/navigation.ts:17`) alimenta menu, atalhos do celular, paleta e `/loja/modulos`, com descrição em cada destino.
- Ctrl+K (`src/components/shell/command-palette.tsx`) acha telas e busca cliente ou protocolo.
- Botão Ajuda abre o guia da tela atual (`src/components/app-shell.tsx:266`).
- Card "Quem precisa agir" com prazo e botão na loja (`src/components/store/next-step-card.tsx`, `src/lib/workflow/store-sale.ts`).
- "Primeiros passos" com progresso na home da loja (`src/app/loja/page.tsx:187,246`).
- Operador abre na tela do seu papel (`src/lib/operator/navigation.ts:4`).
- Cliente vê "Próximo passo" na home e o Pix da entrada logo após o aceite.

**Formulários e retorno**
- Máscaras centralizadas (`src/lib/ui/masks.ts`); CEP preenche o endereço com ViaCEP e BrasilAPI de reserva, sem sobrescrever o que foi digitado (`src/lib/ui/cep.ts`).
- Proposta com validação ao digitar, sugestão de e-mail com erro de digitação, rascunho sem dados pessoais, barra de etapas e estimativa ao vivo (`src/components/application-form.tsx`).
- Decisão do operador pré-preenchida, com motivos prontos e rascunho da IA (`src/components/decision-form.tsx`).
- Configurações com rascunho por aba e aviso ao sair sem salvar (`src/components/operator/settings-form.tsx`).
- `ConfirmAction`, `PendingSubmit`, `PageLoading`, `RouteError` e `store-toast` já existem: a maior parte das melhorias abaixo só reaproveita esses componentes.
- PWA, service worker e página offline para o cliente.

**Regras e segurança**
- Dinheiro em centavos, RLS por loja com unidade ativa por requisição, idempotência em boleto, repasse, e-mail e webhook, decisão de crédito humana.

## 4. Encontrar as funções (sem remover nenhuma)

| Problema | Onde | Como facilitar |
| --- | --- | --- |
| Sem favoritos e sem "recentes" | menu e paleta | Grupo **Fixados** no topo do menu e da paleta (o usuário fixa as telas que usa). **Recentes** (últimas 5 telas e registros) ao abrir a paleta. Cabe em `localStorage`, sem banco |
| Todos os itens com o mesmo peso | `navigation.ts`, `app-shell.tsx:147-200` | Cada grupo mostra primeiro os 3 itens mais usados pelo papel; o resto fica em "Ver tudo do grupo". Nada sai do menu, só muda a ordem e a dobra |
| Paleta esconde a descrição | `command-palette.tsx:81` | Mostrar a descrição abaixo do nome. Criar `operatorNavigation()` com descrições, igual ao da loja |
| Busca não acha venda, parcela, boleto ou antecipação | `src/components/search-results.tsx:25-28` | Incluir esses registros na busca, com link para a venda |
| Busca da loja mostra o status do operador | `search-results.tsx:62` | Passar `store={area==="store"}` para mostrar "Falta informação (sua vez)" |
| Atalho "tecla /" anunciado na loja não existe | `search-results.tsx:42` | Ligar o atalho na loja |
| `/loja/modulos` não mostra "Matriz e filiais" para quem administra a rede | `src/app/loja/(app)/modulos/page.tsx:9` | Passar `networkAdmin` como o layout faz |
| Ordem por papel sem admin no operador | `app-shell.tsx:187` | Incluir admin |
| Configurações (~20 telas) só pela visão geral | `operador/configuracoes/*` | Item "Configurações" no menu do admin, com a busca que já existe |
| Ajuda em 4 portas (Central, Guia, Treinamento, Recursos do painel) | `navigation.ts` | Manter as 4 páginas, mas com uma entrada "Ajuda" que abre abas para cada uma |
| Telas parecidas sem explicar a diferença (Dinheiro da loja; Cobrança, Financeiro e Resultados do operador; `caixa`/`pendencias`/`tarefas`) | menus | Abas no topo ligando as telas irmãs, com uma linha "Para que serve" em cada uma. Ex.: na loja, Dinheiro abre com abas Antecipações · Movimento do dia · Financeiro · Mensalidade |
| Telas extras pesam no menu de quem não usa (mural, TV, metas, funil, etiquetas, materiais, avaliações) | `navigation.ts:76,94` | Manter as telas, mas quem nunca usou vê esses itens agrupados em "Mais ferramentas", com opção de fixar. O `PRODUCT.md` já diz que mural e ranking ficam fora da experiência inicial |

## 5. Orientação: o usuário sempre sabe o próximo passo

- **Status com dono.** Hoje só `needs_information` diz "sua vez" (`src/lib/ui/labels.ts:13`). Fazer o mesmo para todos os status, por painel:
  - Loja: `approved` vira "Aprovada · conclua a venda (sua vez)"; `submitted` vira "Com a CredMaisPay".
  - Antecipação "Pendente" (`labels.ts:234`) vira o motivo real ("Aguardando aceite do cliente", "Aguardando entrada", "Aguardando liberação do financeiro").
  - Parcela "Programada"/"Enviada" (`labels.ts:260-262`) vira "Boleto enviado ao cliente".
- **Fluxo da loja até o fim.** O fluxo termina na entrega (`store-sale.ts:85`). Acrescentar o passo "Antecipação: {situação}" com link para a antecipação da venda.
- **Fluxo do operador com dono.** "Aceitar o contrato" (`src/lib/workflow/operator-application.ts:58`) sugere que o operador aceita; trocar para "Aceite do cliente" e mostrar quem age em cada passo, como já é na loja.
- **Tour quebrado.** O passo 6 do tour (`src/components/store/store-tour.tsx:15`) aponta para elementos que não existem e o cartão cai no meio da tela. Apontar para `a[href="/loja/ajuda"]`. Abrir o tour uma vez no primeiro acesso (suposição: hoje só abre pela Ajuda).
- **Home da loja em camadas.** São ~12 blocos e até 7 faixas de aviso (`src/app/loja/page.tsx:216-358`). Sem remover nenhum: no topo, um bloco "Agora" que junta as faixas numa lista com prioridade; abaixo, os demais blocos recolhíveis, lembrando a escolha do usuário.
- **Ficha da proposta do operador em abas.** `operador/solicitacoes/[id]/page.tsx` (592 linhas, ~30 componentes) mistura análise, cobrança, repasse e auditoria. Organizar em abas Análise · Venda e cobrança · Antecipação · Histórico; o analista abre em Análise.
- **Fila do operador com filtros salvos.** A fila (`operador/fila/page.tsx`) tem muitos controles juntos. Deixar busca e etapa à vista, o resto em "Mais filtros", e permitir salvar filtros ("Minhas urgentes", "Loja X").

## 6. Linguagem única nos três painéis

| Hoje | Problema | Proposta |
| --- | --- | --- |
| "Repasse da entrada" (loja paga a CredMaisPay, `store-sale.ts:59`) e "Repasse enviado" (CredMaisPay paga a loja, `src/lib/push/send.ts:125`) | Mesma palavra para direções opostas | **Antecipação** = CredMaisPay paga a loja. **Envio da entrada** = loja repassa a entrada à CredMaisPay |
| `/repasses` é "Recebimentos" na loja e "Antecipações" no operador; auditoria alterna "Pagamento à loja", "Antecipação", "Repasse concluído" (`labels.ts:54-57,195`) | Quatro nomes para o mesmo dinheiro | "Antecipações" em todos os painéis; na loja, subtítulo "o que você recebe da CredMaisPay" |
| Solicitação, proposta e ficha | Mesma esteira, três nomes; "Fichas online" e "Solicitações" em grupos diferentes | **Solicitação** em toda parte; a ficha vira "Solicitação recebida pelo link" e fica junto das solicitações |
| `/loja/consulta` ("Ver cadastro pelo CPF", "Consultar CPF no crediário", "Consultar CPF") e `/loja/consultas` ("Consultas de crédito", bureau) | Nomes quase iguais para coisas diferentes | "Buscar cliente pelo CPF" e "Consulta de crédito (bureau)" |
| "Checklist", "Ranking", "Safra", "Funil" | Inglês e jargão | "Lista de conferência", "Classificação"; "Safra" e "Funil" com explicação de uma linha na tela e no glossário |

Criar um glossário curto no Guia de uso com esses termos e usar um só arquivo de rótulos (`src/lib/ui/labels.ts`) como fonte para os três painéis.

## 7. Formulários mais rápidos

**Padrões inteligentes (o sistema decide o óbvio, o usuário pode mudar)**
- Lojas que aceitam empresa abrem a proposta com "empresa" marcado (`application-form.tsx:117`). Marcar pelo documento digitado: CPF = pessoa física, CNPJ = empresa.
- O 1º vencimento é pedido na proposta e de novo na venda (`solicitacoes/[id]/venda/page.tsx:146`). Trazer o valor da proposta já preenchido na venda.
- Um PDF com 3 meses de extrato precisa ser anexado 3 vezes (`application-form.tsx:720`). Aceitar 1 a 3 arquivos no mesmo campo e conferir os meses.
- Despesas (10 campos opcionais) ficam recolhidas em "Informar despesas", abertas quando o usuário quer.

**Máscaras, teclado e preenchimento**
- Ficha pública (`src/app/ficha/[slug]/self-service-form.tsx`):
  - celular sem máscara (linha 101) e CEP sem máscara nem busca de endereço (linha 108); usar `maskPhone`, `maskCep` e `fillAddressFromCep`, como a proposta já faz;
  - UF em texto livre (linha 119); usar o mesmo seletor de UF da proposta;
  - CPF validado só no servidor (linha 98); validar ao sair do campo com `customerFieldError`;
  - erro "Confira estes campos" só no fim (linha 70); marcar `aria-invalid` e focar o primeiro campo com erro;
  - faltam `autoComplete` de cidade, UF e complemento (linhas 109-118);
  - formulário longo sem rascunho; guardar campos não sensíveis em `sessionStorage`.
- Cadastro de cliente na loja (`src/components/customer-registration-form.tsx`): celular e CEP sem máscara (47, 56), sem busca de endereço, UF em texto (62), nenhum `autoComplete` (30), renda exibida como "1500.00" (64).
- Cadastro do cliente (`src/app/cliente/cadastro/[[...slug]]/registration-form.tsx`): celular sem máscara (75), erro agrupado sem dizer o campo (9), código de 6 dígitos sem envio automático ao completar (54).
- Campos de dinheiro com `type="number"` (`application-form.tsx:611,618,683,690`, `decision-form.tsx:85-86`) atrapalham quem digita "1.500,00" em alguns Android (suposição). Usar `type="text" inputMode="decimal"` com `parseMoneyCents`, que já aceita os dois formatos. Conferir antes que o servidor usa `parseMoneyCents` em todos.
- Marcar campos de um só jeito: "(opcional)" nos poucos opcionais.

## 8. Retorno ao usuário, celular e acessibilidade

**Carregamento, erro e confirmação**
- 33 formulários com `<form action>` sem estado de carregamento (ex.: `loja/clientes/[id]/page.tsx:126,141,152`, `operador/cobrancas`, `operador/fechamento`, `operador/consultas`). Trocar o botão por `PendingSubmit`.
- No app do cliente, "Aceitar acordo" e "Recusar" sem carregamento, e "Recusar" sem confirmação (`src/app/cliente/(app)/proposals.tsx:24-27`). Usar `PendingSubmit` e `ConfirmAction`.
- Sem `loading.tsx` em `/c/[token]`, `/pagar/[token]`, `/identidade`, `/enviar`, `/ficha`, `/rua` e login do cliente. Criar com `PageLoading`.
- Sem `error.tsx` em `/rua`, `/unidades` e links públicos, e sem `global-error.tsx`. Reaproveitar `RouteError` com `variant="customer"`.
- Link vencido mostra "Voltar ao painel" (`src/app/not-found.tsx`). Nos links do cliente, mostrar "Abrir app do cliente" e o WhatsApp da loja para pedir novo link (`src/app/c/[token]/page.tsx:68`).
- Nenhuma ação tem "Desfazer". Começar pelas simples (remover etiqueta, marcar como feito) com aviso e botão "Desfazer" no `store-toast`.

**Celular**
- Tabelas só rolam para o lado (`src/app/globals.css:1361`). Nas telas da loja usadas no balcão, mostrar como cartões ou fixar a primeira coluna.
- Selfie: tira 3 fotos em ~2 s sem aviso (`src/app/identidade/[token]/capture-form.tsx:73-78,120`). Mostrar "Foto 1 de 3…" e uma moldura oval no vídeo.
- Envio pelo celular: o campo de arquivo não bloqueia durante o envio (`src/app/enviar/[token]/phone-uploader.tsx:55`). Usar `disabled` e mostrar miniatura do arquivo enviado.
- Áreas de toque abaixo de 44 px (`globals.css:111,266,287`, botão de `confirm-action.tsx:23`). Aumentar para 44 px em `@media (pointer: coarse)`.

**Acessibilidade**
- "Enviado" só por ícone e cor (`phone-uploader.tsx:63`): incluir o texto.
- Botão da ficha só com ícone girando durante o envio (`self-service-form.tsx:136`): texto "Enviando…" e `aria-busy`.
- Opções da decisão distinguidas pela cor (`decision-form.tsx:76-79`): conferir contraste (suposição).

**Velocidade percebida**
- O contrato do cliente faz duas consultas uma após a outra (`src/app/c/[token]/page.tsx:58-60`). Rodar as duas juntas com `Promise.all`.
- `/loja` e `/rua` carregam tudo antes de mostrar a tela. Separar os blocos lentos em `<Suspense>`, como `cliente/(app)/inicio` já faz.

## 9. Notificações levam direto à ação

- Notificação sem tela mostra "Sem tela disponível" (`src/lib/ui/notifications.ts:83`). Preencher o link para todos os tipos.
- Push de antecipação abre a lista (`send.ts:124`). Abrir a antecipação daquela venda.
- Push de vencimento do cliente abre o início (`send.ts:159`), embora `paymentDetailHref` exista. Abrir o Pix daquela parcela.
- Conferir os modelos de WhatsApp e e-mail pelo mesmo critério: um toque leva à ação (não verificado).

## 10. Cliente: menos passos, mesma funcionalidade

- **Uma sequência única por venda.** Identidade (`/identidade/[token]`, enviada pelo operador) e aceite (`/c/[token]`, enviado pela loja) são links separados. Manter as duas etapas, mas encadeá-las: ao terminar a selfie, o cliente segue direto para o contrato; o fim da identidade (`capture-form.tsx:100`) diz o próximo passo e quando.
- **Aba "Conta" vira "Mais"** e a página `/cliente/mais` agrupa os ~15 destinos em seções (Minha conta · Ajuda · Ofertas e indicações). "Ajuda" pode virar a 5ª aba.
- **"Pagar próxima parcela"** em destaque no início, com Pix em um toque; boleto como segunda opção.

## 11. Fluxo do balcão (loja) com menos espera

Hoje, da aprovação ao link de aceite, são ~4 telas e 2 esperas ("A CredMaisPay ainda não gerou o contrato"). Sem mudar regras:
- Avisar a loja (push e na tela) quando o contrato ficar pronto, com botão direto "Enviar link ao cliente".
- Na mesma tela, enviar por WhatsApp e e-mail com um toque e mostrar "enviado às 14:32 · reenviar".
- Decisão de produto: enviar o link automaticamente ao cliente assim que o contrato for gerado (seção 13).

## 12. Escala: evitar números errados e telas lentas

Estes pontos aparecem para o usuário como "a tela não mostra tudo" ou "o total está errado". Corrigir antes de crescer.

| Prioridade | Problema | Onde | Correção |
| --- | --- | --- | --- |
| P0 | Listas de lojas param na 1.000ª sem avisar (limite do PostgREST, `src/lib/queries/batch.ts:24`) | `operador/cobrancas/page.tsx:69`, `auditoria/page.tsx:67`, `mensalidades/page.tsx:62,80,81`, `repasses/page.tsx:74`, `avaliacoes/page.tsx:33`, `materiais/page.tsx:23` | Paginação ou RPC agregada |
| P0 | Relatório mensal percorre loja por loja e lê `stores` sem paginar; com milhares de lojas estoura 210 s, o total do operador sai incompleto e trava os outros crons | `src/app/api/cron/notificacoes/route.ts:555-600` | Lotes por rodada; totais do operador por uma RPC |
| P0 | Um único `flock` e chamadas sequenciais: job lento atrasa boletos e antecipações | `deploy/cron.sh` | Trava por grupo (crítico: boletos, antecipações; lento: IA, bureau, relatórios) |
| P1 | Contas em memória sobre listas cortadas | `operador/vencidas/page.tsx:49-52` (5.000), `pre-aprovados/page.tsx:95-96`, `operador/lojas/page.tsx:25`, `fila/page.tsx:70`, `atendimentos/page.tsx:79`, `loja/repasses/page.tsx:74-77` | RPCs paginadas com contagem no banco |
| P1 | Carnê inteiro emitido de uma vez, ~24+24 boletos por minuto e 6 a 8 consultas por boleto | `src/lib/bank/boleto-charge.ts:12-30,111` | Emitir por janela de vencimento; uma RPC por boleto |
| P1 | Asaas sem retry e sem tratamento de 429; webhook processado na hora | `src/lib/bank/asaas-api.ts:44`, `src/app/api/webhooks/asaas/route.ts` | Retry com backoff; webhook grava e responde, rotina processa |
| P1 | Possível falta de índice `installments(status, due_on)` (suposição) | migration nova | Confirmar com `EXPLAIN` |
| P2 | Tabelas que só crescem: `audit_events`, `asaas_webhook_log`, `notification_jobs`, `operational_deliveries` | banco | Retenção ou partição |
| P2 | Só logs e heartbeat | `/api/cron/saude` | Duração, falhas e fila por job; latência do Asaas |
| P2 | App, banco e worker de visão na mesma VPS compartilhada | infraestrutura | Separar o banco quando o volume pedir |

Manutenção (P3): ~40 cópias locais de `money`/`brazilToday`; `fetch` ao Resend em 8 lugares apesar de `src/lib/messages/delivery.ts`; modo prévia (`src/lib/preview/rpc.ts`, 108 KB) duplica regras do banco; funções SQL redefinidas em várias migrations (1.345 `create function` para 836 nomes).

## 13. Roteiro

Cada fase pode ser publicada sozinha e não remove nada.

1. **Correções rápidas (1 semana).** Máscaras e CEP nos formulários (seção 7), `PendingSubmit` nos 33 formulários, `loading.tsx`/`error.tsx` nos links públicos, tour corrigido, status da busca da loja, `Promise.all` no contrato, links diretos das notificações. Baixo risco, ganho visível.
2. **Linguagem (1 semana).** Termos únicos da seção 6 em `labels.ts`, glossário no Guia de uso, status com dono (seção 5).
3. **Encontrar (1 a 2 semanas).** Fixados, Recentes, descrições na paleta, busca de vendas, boletos e antecipações, abas entre telas irmãs, ordem do menu por papel, "Mais ferramentas" com opção de fixar. Todas as URLs continuam iguais.
4. **Escala P0 (1 a 2 semanas, em paralelo com 2 e 3).** Seção 12. Critério: teste com 3.000 lojas sintéticas, totais corretos, relatório mensal concluído sem travar outros crons.
5. **Fluxos guiados (2 semanas).** Home da loja em camadas, ficha da proposta em abas, fila com filtros salvos, venda com vencimento já preenchido, extratos num campo, identidade encadeada ao aceite, "Pagar próxima parcela".
6. **Robustez (contínuo).** P1 e P2 da seção 12.

Não mexer em regras de dinheiro (taxas, antecipação, baixa) na mesma entrega que mexe em menu ou textos.

## 14. Decisões do dono do produto

1. Termos oficiais: "Antecipação" e "Solicitação" em todos os painéis?
2. Quais telas entram em "Mais ferramentas" para quem nunca as usou (continuando disponíveis e fixáveis)?
3. O link de aceite pode ser enviado automaticamente ao cliente quando o contrato é gerado?
4. A identidade e o aceite podem ser encadeados numa sequência única para o cliente?
5. Meta de volume para 12 meses (lojas, vendas/mês), para decidir quando separar a infraestrutura.
