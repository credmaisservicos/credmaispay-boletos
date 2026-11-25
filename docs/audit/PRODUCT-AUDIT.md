# Auditoria de produto

Base observada em 25/11/2026. HEAD `b1bd14f`, branch `feat/branch-store-commerce-onboarding`, com alterações locais. O [parecer independente](INDEPENDENT-REVIEW.md) registra o confronto com a auditoria histórica e as limitações de validação.

## Escopo e tarefas

| Público | Trabalho principal | Módulos relacionados |
| --- | --- | --- |
| Responsável da loja | Receber ficha, propor crediário, resolver pendências, concluir venda e conferir antecipação | Início, solicitações, clientes, ficha pública, catálogo, consultas de crédito, agenda, orçamentos, estoque, vendas pagas, entrega, pós-venda, caixa, recebimentos, avisos, suporte e unidades |
| Funcionário de loja | Atender conforme perfil e unidade | Mesmos domínios conforme capacidade de vender, clientes, estoque, consultas, financeiro e visibilidade atribuída. Associação por unidade no caso de equipe |
| Operador analista | Priorizar, pedir informação e decidir crédito | Fila, casos, documentos, capacidade, parecer auxiliar, bureau com finalidade e limites, restrições e pré-aprovações conforme acesso |
| Operador financeiro | Conferir recebimentos, divergências e repasses | Cobrança, acordos, caixa, conciliação, fechamento, antecipações, auditoria operacional e exportações conforme acesso |
| Operador administrador | Gerir operação, lojas, times e ajustes | Cadastros, convites, configuração, auditoria, LGPD, saúde, captação, resultados e funções de analista/financeiro |
| Cliente final | Conferir compra, aceitar contrato, pagar, emitir comprovante e pedir ajuda | App, compras, parcelas, renegociação, documentos, alertas, segurança, atendimento, entrega e pós-venda. O portador de link tem escopo daquela venda |
| Equipe de rua | Enviar e acompanhar fichas e contatos de lojas parceiras | Início, ficha, agenda, contatos, metas e comissões. Vendedor e coordenador têm responsabilidades distintas |

Os caminhos de produto, de autenticação e de integrações estão no [inventário de arquitetura](ARCHITECTURE-AUDIT.md), com a matriz operacional em [Auditoria funcional](FUNCTIONAL-AUDIT.md).

## Regras a preservar

- A loja vende e acompanha. A CredMaisPay financia, cobra e assume o risco. O Asaas é o único provedor financeiro. Separar “entrada recebida”, “repasse da entrada” e “antecipação à loja” nos textos.
- A decisão de crédito é humana. A aprovação automática de casos fáceis já prevista permanece opcional e sujeita à decisão administrativa. IA e OCR são auxiliares, sem recusa ou bloqueio automático. Resultado de bureau fica fora da IA.
- O aceite vincula versão e evidências do contrato. Emissão e pagamento têm estados próprios. A antecipação depende de contrato aceito e de entrada resolvida, com uma antecipação por venda conforme a regra comercial. Cancelamento e entrega mantêm os bloqueios definidos.
- Unidade ativa é validada por requisição. Convite de filial com login próprio e destino de repasse na matriz é um modelo distinto de múltiplas unidades geridas pelo mesmo login. Venda paga na loja e crediário têm objetos e consequências diferentes.
- Óticas são o escopo inicial. Convites específicos habilitam comércio variado. Preserve opções existentes e acesso legado quando retirar entradas secundárias da primeira experiência.

Fontes [Produto](../../PRODUCT.md) · [Múltiplas unidades](../multiple-units.md) · [Definições de papéis da loja](../../src/lib/store/permissions.ts) · [Definições de papéis do operador](../../src/lib/operator/permissions.ts).

## Divergências e sobreposições

- O escopo inicial exclui ranking e mural, mas o menu da loja ainda oferece ambos e Início contém chamadas associadas. Decisão P2 de entrada inicial, com preservação de equipe legada. [Menu](../../src/lib/store/navigation.ts#L68) · [Início](../../src/app/loja/page.tsx#L219).
- `/operador`, documentado como entrada do painel, retornou 404 na prévia, enquanto a fila retornou 200. Login, raiz do host e logo também têm destinos diferentes para Financeiro pela leitura. [Entrada](../../src/app/inicio/page.tsx#L8) · [Proxy](../../src/proxy.ts#L123) · [Logo](../../src/components/app-shell.tsx#L137).
- Ficha online é captação, e solicitação é proposta. A lista de fichas tem ação de conversão explícita. A aba atualmente as posiciona sob o mesmo nome. Validar uma entrada irmã e a linguagem sem introduzir outro cadastro. [Fichas](../../src/app/loja/fichas/page.tsx#L177) · [Menu](../../src/lib/store/navigation.ts#L29).
- Caixa de entrada, fila de crédito e “Todas as solicitações” respondem a perguntas distintas. A ficha e a venda podem apontar para a mesma próxima ação, preservando o contexto de cada registro. Pagamentos e Conta podem ter atalhos complementares para recibos e suporte.
- O inventário histórico menciona cinco actions sem consumidor localizado. Antes de chamar de abandonadas, rastrear formulários, imports, handlers, uso dinâmico, testes e compatibilidade de URL. [Plano histórico](../auditoria/2026-11-15-271af39d9bf0b46455bfacdfb5aa9d91730c1a54/07_PLANO_DE_CORRECAO.md#L22).
