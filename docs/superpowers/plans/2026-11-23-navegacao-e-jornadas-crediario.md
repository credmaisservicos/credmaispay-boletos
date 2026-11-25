# Navegação e jornadas do CredMaisPay

> Para implementar este plano, use `executing-plans` ou `subagent-driven-development`. Cada entrega deve poder ser revisada e validada separadamente.

**Objetivo.** A pessoa identifica onde está, qual unidade está operando, o que precisa fazer e de quem depende o próximo passo.

**Arquitetura.** As rotas existentes continuam sendo os destinos. O menu e os atalhos do operador e da loja partem do mesmo conjunto de destinos permitidos por painel. Os detalhes da solicitação e da venda mantêm suas responsabilidades e usam o mesmo estado para orientar a próxima ação. No portal do cliente, a navegação acompanha a tarefa e mantém os links recebidos por mensagem.

**Stack.** Next.js, React, TypeScript e os componentes e estilos existentes.

**Referências.** [Produto e regras](../../../PRODUCT.md), [sistema de design dos painéis](../../design/sistema-paineis.md), [auditoria de UX](../../qa/2026-11-13-auditoria-ux.md) e [plano anterior de fluxos operacionais](2026-11-15-fluxos-ux-operacionais.md). A inspeção deste plano foi feita no código local. O Refero retornou assinatura inativa e as referências de design vieram do projeto e do guia local de foco e formulários da skill.

## O que causa atrito hoje

| Onde | O que aparece no código | Risco para a tarefa |
| --- | --- | --- |
| Loja | A barra móvel usa “Vender” para abrir a criação e “Pedidos” para abrir a lista, conforme o perfil. Solicitações também reúne ficha online, agenda, orçamento, pós-venda e funil. | A lista de trabalho perde destaque para quem vende. O mesmo espaço muda de sentido entre perfis. |
| Ficha e venda | O formulário já tem quatro etapas. Depois do envio, a ficha oferece código, aceite no balcão e entrega, enquanto a tela de venda mostra o link, o andamento e o carnê. | Quem está no balcão precisa descobrir em qual tela continuar e se o próximo passo é da loja, do cliente ou da CredMaisPay. |
| Operador | Caixa, fila, pendências e lembretes têm destinos próprios. A barra móvel reserva lugares para Caixa e Lembretes, mas não para Financeiro. Relatórios reúne nove destinos para alguns perfis. | As tarefas competem pela navegação principal e abas extensas escondem destinos fora da área visível. |
| Cliente | Início já tem atalhos de parcelas, recibos, renegociação e atendimento. “Conta” também reúne negociação, pós-venda e ofertas e fica marcada como ativa nessas telas. | O item selecionado não explica onde o cliente está. Recibos, contratos e ajuda aparecem em vários lugares com rótulos diferentes. |
| Configurações | O índice atual abre categorias em um grid e já busca seções e preserva links antigos. | Abrir uma categoria faz sobrar espaço na coluna ao lado. A dimensão da tela define quanto o menu parece organizado. |

## Navegação proposta

| Perfil | Destinos frequentes | Como encontrar o restante |
| --- | --- | --- |
| **Loja e ótica** | Início · Solicitações · Clientes. No celular, o quarto item é Mais. “Nova solicitação” é a ação principal de Início e de Solicitações para quem pode vender. | Mais dá acesso a Recebimentos, Operação da loja e Minha loja. Agenda, orçamento e pós-venda ficam em Operação da loja. Consultas ficam junto de Clientes. A unidade ativa aparece no cabeçalho e as telas mantêm o seletor existente. |
| **Operador** | Caixa de entrada · Crédito · Cobrança · Financeiro · Lojas e vendas, conforme o papel. No celular, até três destinos de trabalho e Mais. | A área Crédito abre na fila e oferece “Todas as solicitações”. “Analisar em sequência” fica como ação da fila. Financeiro reúne antecipações, conciliação e fechamento. Lojas e vendas reúne cadastros, clientes, contratos e cancelamentos. Relatórios e Configurações continuam identificados por nome. |
| **Cliente** | Início · Pagamentos · Compras · Conta. | Renegociação e recibos ficam ligados a Pagamentos. Contrato, entrega e pós-venda ficam ligados à compra. Conta concentra dados, avisos, segurança e preferências. Atendimento continua acessível de Início e dentro da tarefa em que a dúvida surgiu. |
| **Equipe de rua** | Início · Agenda · Contatos · Metas · Comissões. “Nova ficha de cliente” continua como ação de Início. | Aproveitar a confirmação existente para mostrar protocolo, loja que recebeu e acesso às fichas enviadas. |

O celular usa para cada destino o mesmo nome do desktop. Na loja, notificações podem manter atalhos para a ficha. No operador, Lembretes, Pendências e os dois atendimentos ficam acessíveis pela Caixa de entrada. Em cada área, o item escolhido permanece visível e marcado. Listas de módulos longas ficam em uma página de área ou em “Mais opções”, com o destino atual exposto, sem criar outra camada de abas dentro de uma aba.

## Jornada principal

```mermaid
flowchart LR
  A["Loja envia a solicitação"] --> B["Operador analisa"]
  B -->|Pede documento| C["Loja corrige a pendência"]
  C --> B
  B -->|Aprova| D["Loja conclui a venda"]
  D --> E["Cliente confirma e aceita o contrato"]
  E --> F["Cliente acompanha e paga as parcelas disponíveis"]
  E --> G["Financeiro acompanha a antecipação conforme as regras atuais"]
```

Os detalhes mostram **situação atual**, **quem precisa agir** e **uma ação principal adequada ao estado e ao perfil**. Uma ficha pode mostrar “Aguardando análise da CredMaisPay”, “Enviar comprovante de endereço”, “Concluir venda até [data]”, “Copiar link para o cliente aceitar” ou “Registrar entrega”, conforme o estado. Quando houver espera, informar o motivo e oferecer a opção de conferir ou reenviar o link se o perfil puder.

**Decisões de interface.** Usar filtros com nomes da tarefa, como “Precisa de ação”, a partir dos recortes existentes. Mostrar a ficha da ótica em uma coluna no celular. Usar cartões para a ação atual e resumos, listas para tarefas e tabelas para comparar registros. Reutilizar Manrope, superfícies, bordas, cores de estado e componentes do painel. Usar nome visível, foco, texto de estado e feedback ao concluir. O destino “Voltar às solicitações” mantém os filtros, a busca e a unidade que a pessoa usava.

## Ordem de implementação

### 1. Atalhos, nomes e menus

Arquivos principais — `src/components/app-shell.tsx`, `src/app/loja/layout.tsx`, `src/app/operador/layout.tsx`, `src/app/loja/page.tsx` e `src/app/loja/solicitacoes/page.tsx`.

- [ ] Levantar os links do menu por papel, seus destinos, as checagens da página e os atalhos equivalentes.
- [ ] Na loja, manter “Solicitações” como destino móvel estável, abrir a lista e destacar “Nova solicitação” para quem pode vender. Separar as ações comerciais que hoje aparecem como abas de Solicitações.
- [ ] No operador, reordenar destinos pelos papéis existentes (`admin`, `analyst`, `finance`), com fila visível para análise e antecipações e conciliação visíveis para financeiro. Manter a Caixa como entrada para pendências e atendimentos.
- [ ] Conferir o item ativo em tela inicial, página filha e link com filtros. Conferir loja bloqueada, unidade única, troca de unidade em duas abas, filtros ao voltar e foco ao fechar “Mais”.

### 2. Da solicitação ao carnê

Arquivos principais — `src/components/application-form.tsx`, `src/components/store/next-step-card.tsx`, `src/app/loja/solicitacoes/[id]/page.tsx`, `src/app/loja/solicitacoes/[id]/venda/page.tsx` e `src/app/operador/solicitacoes/[id]/page.tsx`.

- [ ] Aproveitar as quatro etapas do formulário. Mostrar a etapa atual, levar o foco ao campo com erro e manter arquivos selecionados enquanto a tela estiver aberta, quando tecnicamente disponíveis. A descrição do rascunho deixa claro que o salvamento no aparelho guarda somente dados comerciais.
- [ ] Após enviar, mostrar protocolo e status. Na decisão do operador, manter pedido de correção e decisão humana; na volta da loja, abrir a pendência certa com rótulo do documento.
- [ ] Fazer a ficha e a tela de venda apontarem para o mesmo próximo passo canônico. Após concluir a venda, mostrar opções já disponíveis de copiar link, enviar novamente e aceitar no balcão. Distinguir “Link gerado”, envio solicitado e confirmação de entrega, quando houver evidência de cada um.
- [ ] Conferir aprovação expirada, erro no envio, contrato pendente ou aceito, entrada devida pelo cliente ou repasse pendente da loja, carnê aguardando emissão, venda cancelada e entrega já registrada. Cada estado precisa de texto e da ação correta.

### 3. Portal do cliente e equipe de rua

Arquivos principais — `src/app/cliente/(app)/customer-nav.tsx`, `src/app/cliente/(app)/inicio/page.tsx`, `src/app/cliente/(app)/mais/page.tsx`, `src/app/cliente/(app)/pagamentos/page.tsx`, `src/app/cliente/(app)/compras/[saleId]/page.tsx`, `src/app/c/[token]/page.tsx`, `src/app/rua/page.tsx` e `src/app/rua/nova/page.tsx`.

- [ ] Em Início, destacar o contrato pendente ou a próxima parcela disponível conforme a situação. Em Pagamentos, deixar claras as visões “Em aberto”, “Em atraso” e “Pagos” e onde enviar comprovante.
- [ ] Em Compras, oferecer contrato e acompanhamento da entrega no contexto da compra. Para óticas, aproveitar o andamento de laboratório e retirada onde já estiver disponível para o cliente. Em Conta, mover ações de planejamento para um grupo secundário e deixar pagamentos e pós-venda marcados nos destinos correspondentes.
- [ ] No link enviado ao cliente, começar pelo contrato quando houver aceite pendente. Para link inválido, orientar como pedir outro. Mostrar “Comprovante em análise” onde haveria ação de pagamento se o fluxo atual estiver bloqueado pela conferência.
- [ ] Na rua, dar retorno depois do envio com protocolo e acesso ao acompanhamento. Confirmar que a rota funciona em conexão intermitente e mantém a proteção contra reenvio duplicado.

### 4. Configurações e consistência de telas

Arquivos principais — `src/app/operador/configuracoes/page.tsx`, `src/app/operador/configuracoes/sections.ts`, `src/app/operador/configuracoes/settings-navigation.tsx`, `src/components/operator/settings-form.tsx`, `src/styles/skin.css` e os estilos já usados pelos painéis.

- [ ] Usar uma lista de categorias em coluna única. Conservar busca e compatibilidade com endereços e âncoras existentes. Exibir um formulário por seção com rótulo consistente de “Salvar alterações” e feedback próximo à ação.
- [ ] Padronizar menu de opções, cabeçalho, ações secundárias e estados de erro e vazio nas telas tocadas. Em largura estreita, mover ações para a linha seguinte; manter o texto de botões como “Corrigir classificação” legível.
- [ ] Conferir navegação por teclado, foco ao abrir e fechar diálogos, feedback de salvamento, retorno sem perder alterações no formulário, 200% de zoom, modo escuro e movimento reduzido.

## Como medir e aceitar

Antes da primeira entrega, registrar tempo, toques e desvios em um cenário fictício por tarefa. Repetir os mesmos cenários depois, com operador, lojista e cliente em homologação. Usar 360, 390, 768, 1280 e 1440 px; conferir foco e áreas de toque de pelo menos 44 px. Os alvos abaixo são critérios propostos para validar o desenho.

| Tarefa | Alvo de validação |
| --- | --- |
| Loja abre uma nova solicitação ou encontra as que precisam de ação | Formulário em até 1 ação a partir de Início; lista filtrada em até 2 a partir de Início. |
| Operador analista encontra a fila e abre um caso | Fila em até 1 ação a partir do menu de trabalho; caso aberto em mais 1, com prioridade de espera preservada. |
| Loja retoma uma venda aprovada e encontra o link do contrato | Ação contextual na ficha e retorno à lista com os filtros preservados. Dadas as etapas concluídas, o lojista identifica quem precisa agir em seguida. |
| Cliente abre a próxima parcela disponível ou encontra o contrato | Parcela em até 2 ações a partir de Início; contrato acessível pelo detalhe da compra e pelo link válido. |
| Operador encontra um ajuste | Busca por “parcelas” e “WhatsApp” retorna os destinos esperados. A seção abre em 1 seleção do resultado. |

Na implementação, validar os fluxos já cobertos em `tests/e2e/05-ficha-cliente.mjs`, `tests/e2e/35-cliente-fluxos.mjs`, `tests/e2e/36-cliente-telas.mjs`, `tests/e2e/38-auditoria-ux.mjs` e `tests/e2e/39-unidades-financeiro.mjs`, além de `pnpm.cmd test` e `pnpm.cmd check`. Acrescentar regressão focada se algum cenário crítico acima estiver fora da cobertura existente. Conferir também relatórios, configurações, notificações, deep links e estados sem dados. Não usar dados reais ou efetuar cobranças para esta avaliação de UX.

**Limites.** O plano cobre organização da interface e navegação. Permissões de servidor, isolamento por unidade, consentimento, decisão de crédito, condições de cobrança e regras de antecipação continuam definidos no produto.

## Implementação e verificação local

As mudanças de navegação, acompanhamento da venda, portal e configurações foram implementadas. A ficha e a venda usam os mesmos estados para orientar sobre aceite, entrada e entrega. Os links de retorno preservam os filtros da lista. O primeiro passo da equipe de rua ganha uma referência para acompanhar a ficha no painel.

- A prévia com dados fictícios foi verificada no Edge em 360, 390, 768, 1280 e 1440 px nas oito telas principais. A revisão visual corrigiu o corte de “Aguardando documentos” e a seta duplicada em Configurações.
- No navegador, foram exercitados o retorno do foco ao fechar “Mais”, o retorno à lista filtrada, a busca por WhatsApp e parcelas, o atalho de aceite na venda e o acesso à próxima parcela a partir de Início.
- As 18 telas do cliente foram auditadas nas larguras do roteiro existente. A checagem de Pagamentos foi repetida após corrigir o detector de contraste para ignorar texto visualmente oculto.
- A troca real entre abas com contas de unidades diferentes e o envio de mensagens, aceite e cobranças com serviços reais dependem de ambiente de homologação configurado.
