# Plano de solução completa do crediário (26/11/2026)

Complementa `docs/analise-sistema-2026-11-26.md` (usabilidade e escala). Este documento cobre três pontos:

1. Como a loja deixa de cadastrar clientes e produtos à mão (importação e integrações).
2. O que um app de crediário completo deveria ter: o que temos e está bom, o que está incompleto, o que falta e o que temos mas precisa ser revisto.
3. O plano de execução de todo o app, em fases, como um desenvolvedor faria.

Base: leitura do código deste worktree e do `PRODUCT.md`. Nada foi executado. Itens marcados "suposição" ou "jurídico" precisam de confirmação antes de virar tarefa.

---

## Parte A. Clientes e produtos sem digitação manual

### A.1 Situação atual

- **Clientes:** existe importação por CSV em `/loja/clientes/importar` (`src/app/loja/clientes/importar/`). Ela tem só 5 colunas (`nome;cpf;telefone;email;nascimento`), aceita no máximo 500 linhas e grava linha por linha (`src/app/actions/wave3.ts:57-77`). Pontos fracos:
  - não importa endereço, renda, profissão nem observações;
  - não aceita planilha Excel (`.xlsx`) nem JSON;
  - não deixa ligar colunas com nomes diferentes (a planilha precisa ter os nomes exatos);
  - só confere CPFs já existentes entre os primeiros 5.000 clientes da loja (`wave3.ts:62`). Acima disso, um CPF repetido vira erro em vez de "ignorado";
  - cliente sem e-mail recebe um e-mail inventado `sem-email+CPF@cliente.invalid` (`wave3.ts:72`), que depois aparece nos dados;
  - não atualiza o cadastro de quem já existe;
  - suposição a conferir: a unidade gravada vem de `context.membership.store_id`. Confirmar que `getAccessContext()` já devolve a unidade ativa (regra de `docs/multiple-units.md`).
- **Produtos:** só há cadastro um por um (`src/app/loja/produtos/novo`, `src/app/actions/products.ts`). O produto já tem SKU, código de barras, marca, unidade, preço e controle de estoque, então tem tudo para receber importação.
- **Clientes que já entram sozinhos:** ficha pública (`/ficha/[slug]`), autocadastro do cliente (`/cliente/cadastro`) e a própria proposta, que cria o cliente.
- **API para lojas:** não existe. Não há chave de API por loja nem aviso automático (webhook) para o sistema da loja.

### A.2 Solução: um "motor de importação" único, com várias portas de entrada

A regra que faz isso dar certo é **uma só esteira**. Planilha, JSON, API, nota fiscal ou integração com sistema de gestão entram pelo mesmo caminho e passam pelas mesmas validações. Assim cada regra existe uma vez só e todas as portas se comportam igual.

```
 Portas de entrada                       Esteira única                              Resultado
 ─────────────────                       ─────────────                              ─────────
 Planilha CSV / Excel  ─┐
 Arquivo JSON          ─┤   1. ler e      2. ligar colunas   3. validar    4. prévia     5. gravar em lotes      relatório
 NF-e XML (produtos)   ─┼─► normalizar ─► (modelo salvo) ─► (mesmas  ─► (novos, ─►  (cria ou atualiza,  ─► + planilha de
 API da loja           ─┤                                    regras do     alterados,    por CPF / SKU)        erros para
 Conector de ERP       ─┘                                    formulário)   com erro)                           corrigir
```

**Banco (uma migration):**
- `import_jobs`: loja, tipo (clientes ou produtos), origem (planilha, json, api, nfe, conector), situação, contagens, quem enviou, quando.
- `import_rows`: cada linha original, a versão normalizada, os erros e a ação proposta (criar, atualizar, ignorar).
- RLS pelas duas com `(select private.current_store_id())`. O `store_id` nunca vem do navegador.
- Gravação final por RPC `security definer` que confere a unidade e o perfil (`clientes_importar`, e um novo `produtos_importar`) e faz `insert ... on conflict (store_id, cpf)` para clientes e `on conflict (store_id, sku)` ou código de barras para produtos, em lotes de 500.
- Retenção: apagar `import_rows` depois de 30 dias. Contêm CPF e telefone.

**Regras comuns:**
- Validação com os mesmos esquemas `zod` dos formulários (`products.ts`, cadastro de cliente). Nenhuma regra é copiada.
- Chave de identidade: CPF para cliente; SKU, depois código de barras, depois nome + marca para produto.
- Modo padrão "criar novos e completar os vazios". Sobrescrever dados existentes só se a loja marcar a opção.
- Sem e-mail inventado: o campo fica vazio, o que exige ajustar a coluna para aceitar nulo.
- **LGPD:** a loja confirma, antes de importar, que tem base legal para tratar aqueles dados. Clientes importados **não** recebem WhatsApp nem e-mail de marketing até darem consentimento. Fica registrado em auditoria quem importou, quando e quantos.
- Arquivos grandes (acima de ~2.000 linhas) são processados por uma rotina em segundo plano, com barra de progresso e aviso quando terminar. A tela não fica travada.

### A.3 As portas de entrada, em ordem de valor

| # | Porta | Para quem | Como funciona | Esforço |
| --- | --- | --- | --- | --- |
| 1 | **Planilha CSV e Excel com assistente** | Todas as lojas | Arrastar o arquivo, o sistema reconhece as colunas pelo nome ("Nome", "Cliente", "Razão social", "Celular", "Fone"...), a loja confirma a ligação e o modelo fica salvo para a próxima vez. Modelos para baixar já preenchidos com exemplo. Aceita `;` e `,`, UTF-8 e Latin-1, datas `dd/mm/aaaa` e valores `1.500,00` | Médio. Para Excel, uma dependência de leitura `.xlsx` (por exemplo `exceljs`, MIT), carregada só nessa tela |
| 2 | **Nota fiscal de compra (NF-e XML) para produtos** | Óticas e lojas de pneus que compram de fornecedor | A loja sobe o XML da nota (ou vários de uma vez). O sistema lê nome, código de barras (EAN/GTIN), NCM, unidade, quantidade e custo, e sugere o preço de venda com a margem padrão da loja. A quantidade pode entrar no estoque | Médio. O XML da NF-e é padronizado e pode ser lido sem serviço pago |
| 3 | **Arquivo JSON** | Lojas com alguém técnico ou com sistema que exporta JSON | Mesmo assistente, formato documentado na Ajuda | Baixo, depois da porta 1 |
| 4 | **API da loja** | Lojas com sistema próprio, ERP ou PDV | Chave de API por unidade, criada pelo responsável em "Minha loja › Integrações". Endpoints `POST /api/v1/clientes` e `POST /api/v1/produtos` (lote de até 500), `GET` para conferir e `Idempotency-Key` para não duplicar. A chave é guardada só como hash, mostrada uma vez, revogável e com limite de chamadas | Médio-alto |
| 5 | **Avisos para o sistema da loja (webhooks de saída)** | Mesmas da porta 4 | A loja cadastra uma URL e recebe avisos assinados: solicitação aprovada, contrato aceito, parcela paga, antecipação enviada. Fecha o ciclo da integração | Médio |
| 6 | **Conectores prontos de ERP** | Lojas que usam sistema de gestão conhecido | "Conectar" com login do próprio ERP e sincronização diária de clientes e produtos. Escolher os 1 ou 2 ERPs mais usados pelas lojas atuais antes de construir (levantar com o comercial) | Alto. Só depois das portas 1 a 5 |
| 7 | **Leitor de código de barras no cadastro de produto** | Todas | Já existe leitor de código de barras no app (commit `a49d6e7`). Ao ler um código que já está em outra unidade da mesma rede, sugerir os dados. Catálogo externo de GTIN é pago: fica fora sem decisão | Baixo |
| 8 | **Copiar da matriz para as filiais** | Redes de lojas | Botão "copiar catálogo da matriz" para a filial nova | Baixo |

**Recomendação:** fazer 1 e 2 primeiro. Resolvem a maior parte do trabalho manual das óticas e lojas de pneus sem a loja precisar de técnico. Depois 3, 4 e 5 juntos, para quem tem sistema. O 6 só com demanda comprovada.

### A.4 Critérios de pronto

- Uma planilha de 5.000 clientes com colunas em ordem e nomes diferentes importa sem digitação. Os erros voltam numa planilha para corrigir e reenviar.
- Repetir a mesma importação não duplica nada.
- Uma NF-e de fornecedor gera os produtos com código de barras e custo.
- Funcionário sem permissão não importa. Cada unidade só vê e grava nos próprios dados (teste SQL com duas unidades, como em `tests/db/`).
- A chave de API de uma loja não lê nem grava dados de outra.

---

## Parte B. Mapa de um crediário completo

Legenda: **Completo** = tem e está bom. **Incompleto** = tem, mas falta parte importante. **Falta** = não tem. **Rever** = tem, mas precisa de ajuste de regra ou posição.

### B.1 Entrada do cliente e venda

| Função | Situação | Observação |
| --- | --- | --- |
| Proposta no balcão com documentos | Completo | Quatro etapas, estimativa ao vivo, envio pelo celular |
| Ficha pública e autocadastro | Completo | `/ficha/[slug]` e `/cliente/cadastro`. Faltam máscaras (relatório de usabilidade) |
| Simulador | Completo | `/loja/simulador`, `/simular` |
| Consulta por CPF antes da proposta | Completo | `/loja/consulta` |
| Pré-aprovados e recompra | Incompleto | Existem listas, mas o cliente com bom histórico não ganha um **limite disponível** que permita a segunda compra sem reenviar documentos. O limite por CPF existe só para o operador (`cpf_credit_limits`) |
| Importação de clientes e produtos | Incompleto | Parte A |
| Catálogo de produtos e estoque | Completo | Com código de barras, SKU e estoque |
| Venda para empresa (B2B, pneus) | Completo | Conferência de poderes do representante |
| Orçamento que vira proposta | Incompleto (suposição) | `/loja/orcamentos` existe. Conferir se o orçamento aceito vira proposta com um toque |
| Integração com PDV ou ERP da loja | Falta | Parte A, portas 4 a 6 |

### B.2 Análise e decisão

| Função | Situação | Observação |
| --- | --- | --- |
| Fila em tempo real com prioridade para quem espera na loja | Completo | |
| Parecer da IA como sugestão | Completo | Nunca decide, por regra |
| Capacidade de pagamento determinística | Completo | `src/lib/capacity/analyze.ts` |
| Bureau (CredPro) com finalidade e teto de custo | Completo | Resultado não vai para a IA |
| OCR de extratos e comparação facial | Incompleto | Ativos, **não homologados**: faltam teste físico contra fraude, calibração e precisão com extratos reais (`docs/operacao-visao.md`) |
| Aprovação automática de casos fáceis | Completo | Desligada por padrão, liga só o administrador |
| Política de crédito por loja ou segmento | Incompleto (suposição) | Taxas por segmento existem. Conferir se o operador consegue definir faixas (valor máximo, parcelas máximas) por loja sem código |
| Pontuação interna de comportamento | Falta, por decisão | O `AGENTS.md` proíbe pontuação sem decisão de produto. Se for decidido, usar só como sugestão, como a IA |
| Open Finance para comprovar renda | Falta | Trocaria os 3 extratos por uma autorização do cliente. Exige parceiro regulado e custo: **decisão de produto** |

### B.3 Contrato e formalização

| Função | Situação | Observação |
| --- | --- | --- |
| Contrato com versão, hash e evidências | Completo | Contratos aceitos preservam texto e versão |
| Aceite eletrônico pelo link e no balcão | Completo | |
| Conferência de identidade no aceite | Incompleto | Link separado do aceite; não homologada |
| CET e encargos no contrato | Incompleto (jurídico) | O modelo cita o custo efetivo (`src/lib/contracts/template.ts`). Conferir com o jurídico se CET, IOF e demais informações obrigatórias estão completos para o tipo de credor da CredMaisPay/Ágil |
| Envio automático do link após aprovação | Falta | Hoje a loja espera o contrato e envia à mão |

### B.4 Cobrança e recebimento

| Função | Situação | Observação |
| --- | --- | --- |
| Carnê de boletos e Pix pelo Asaas | Incompleto | Integrado; **homologação pendente** (recebimento, baixa e transferência ainda não comprovados de ponta a ponta) |
| Pix Automático | Incompleto | Rotina existe; depende da homologação |
| Cartão de crédito | Incompleto (suposição) | Aparece como forma de pagamento da entrada. Conferir se o cliente pode pagar parcela no cartão pelo app |
| Carnê impresso | Completo | `print-carnet-button.tsx` |
| Régua de cobrança por WhatsApp e e-mail | Completo | Com reserva por canal e dia |
| Carta de cobrança e notificação extrajudicial em PDF | Completo | `src/app/operador/cobranca/carta/route.ts` |
| Renegociação e acordos | Completo | Com cancelamento das cobranças antigas |
| Quitação antecipada pelo app | Completo (jurídico) | `/api/cliente/quitacao`. Conferir com o jurídico o desconto proporcional dos juros |
| Segunda via | Completo | Pelo app e pelo atendimento |
| Multa e juros no boleto | Incompleto | Calculados no sistema; aplicação no boleto depende do banco |
| **Negativação (SPC/Serasa)** | Falta | Hoje o sistema só **consulta** o bureau. Não envia inadimplentes para registro. Exige contrato com o birô, aviso prévio ao consumidor e baixa automática quando paga. **Decisão de produto e jurídico** |
| **Protesto de títulos** | Falta | Mesmo caso: decisão e jurídico |
| Cobrança terceirizada (assessoria) | Falta | Exportar a carteira vencida para uma assessoria, com retorno dos acordos. Opcional |
| Cobrança por ligação ou URA | Falta | Opcional |

### B.5 Dinheiro da loja e da CredMaisPay

| Função | Situação | Observação |
| --- | --- | --- |
| Antecipação única por venda com aprovação do financeiro | Completo | Envio pelo Asaas pendente de homologação |
| Conciliação, fechamento, movimento, custos, tesouraria | Completo | Telas sobrepostas (relatório de usabilidade) |
| Mensalidade e taxa de adesão por unidade | Completo | |
| Extrato da loja para o contador (exportação) | Incompleto (suposição) | Exportações limitadas a 5.000 linhas. Faltam formatos para contabilidade (OFX ou planilha por competência) |
| Nota fiscal de serviço da CredMaisPay para a loja (comissão e mensalidade) | Falta (suposição) | Conferir se é emitida fora do sistema |

### B.6 Pós-venda e relacionamento

| Função | Situação | Observação |
| --- | --- | --- |
| App do cliente (PWA) com compras, parcelas, Pix e atendimento | Completo | |
| Pós-venda e entrega (ótica: laboratório e retirada) | Completo | Informativo, como manda o produto |
| Avaliações e indicações | Completo | |
| Aniversários e recompra | Completo | |
| Campanhas segmentadas para clientes bons pagadores | Incompleto | Existem listas e comunicados. Falta campanha "você tem limite para nova compra", que depende do limite disponível (B.1) |
| Programa de fidelidade ou cashback | Falta | Opcional. Só se fizer parte da estratégia comercial |

### B.7 Gestão, segurança e conformidade

| Função | Situação | Observação |
| --- | --- | --- |
| Isolamento por loja e várias unidades | Completo | |
| Verificação em duas etapas, passkey, auditoria | Completo | |
| LGPD: termos, exclusão de conta, retenção por lote aprovado | Incompleto | Prazos de retenção ainda não confirmados (`PRODUCT.md`) |
| Relatórios: safra, funil, indicadores, montar relatório | Completo | Com risco de totais errados acima de 1.000 lojas (relatório de usabilidade, seção 12) |
| API pública e webhooks para lojas | Falta | Parte A |
| Métricas de operação (latência, filas, falhas) | Falta | Só logs e heartbeat |
| Ambiente de testes (sandbox) para lojas integrarem | Falta | Necessário junto com a API |

### B.8 O que temos e precisa ser revisto

A decisão foi não remover funções. Estes itens ficam, mas precisam de ajuste:

1. **Mural da equipe e Metas e ranking** aparecem no menu, mas o `PRODUCT.md` diz que ficam fora da experiência inicial. Alinhar: ou o documento muda, ou os itens vão para "Mais ferramentas".
2. **E-mail inventado** `sem-email+CPF@cliente.invalid` nos clientes importados (`wave3.ts:72`). Polui os dados e pode receber envio. Trocar por campo vazio.
3. **Modo prévia com regras copiadas** (`src/lib/preview/rpc.ts`, 108 KB). Toda regra nova precisa ser escrita duas vezes. Manter a prévia, mas só com dados de exemplo lidos das mesmas regras, sem reimplementar RPCs.
4. **Identidade facial e OCR ligados sem homologação.** Por regra, o resultado não decide nada, mas convém deixar explícito em cada tela que é "em teste" até concluir os testes de fraude.
5. **Duas palavras para o mesmo dinheiro** ("repasse" e "antecipação") e três para a mesma esteira (solicitação, proposta, ficha). Detalhe no relatório de usabilidade, seção 6.

---

## Parte C. Plano de execução de todo o app

Cada fase pode ser publicada sozinha. Nenhuma remove função. Mudanças de regra financeira, de crédito ou de cobrança nunca vão na mesma entrega que menu ou textos.

| Fase | Duração (1 dev) | Entrega | Pronto quando |
| --- | --- | --- | --- |
| **0. Base confiável** | 2 semanas | Itens P0 de escala do relatório de usabilidade (listas acima de 1.000 lojas, relatório mensal em lotes, trava por grupo de cron). Concluir a homologação do Asaas (recebimento, baixa, antecipação) | Teste com 3.000 lojas sintéticas; um ciclo real completo de venda, pagamento, baixa e antecipação comprovado |
| **1. Correções rápidas de uso** | 1 semana | Máscaras e CEP, "Salvando…" nos 33 formulários, carregamento e erro nos links públicos, tour corrigido, notificações com link direto | Lista de conferência da seção 13.1 do relatório de usabilidade |
| **2. Importação por planilha (Parte A, porta 1)** | 2 semanas | Motor de importação, assistente de colunas, CSV e Excel, clientes completos e produtos, relatório de erros, LGPD | Critérios A.4 |
| **3. Linguagem e encontrar** | 2 semanas | Termos únicos, status com dono, Fixados, Recentes, busca de vendas e boletos, abas entre telas irmãs | Mesmo termo nos três painéis; cada status diz quem age |
| **4. NF-e de produtos (porta 2) e cópia da matriz (porta 8)** | 1 semana | Produtos a partir do XML da nota | Nota real de fornecedor gera os produtos com código de barras |
| **5. Fluxo do balcão sem espera** | 2 semanas | Aviso de contrato pronto, envio do link com um toque (ou automático, se decidido), vencimento já preenchido, extratos num campo, identidade encadeada ao aceite | Da aprovação ao link do cliente sem ação repetida |
| **6. Limite disponível e recompra** | 2 semanas | Limite por cliente visível para a loja, segunda compra dentro do limite sem reenviar documentos (decisão humana mantida), campanha "você tem limite" | Exige decisão de produto (item 2 abaixo) |
| **7. API, webhooks e sandbox (portas 3 a 5)** | 3 semanas | Chave por unidade, endpoints de clientes e produtos, avisos assinados, documentação na Ajuda, ambiente de testes | Uma loja de teste integra sem ajuda do dev |
| **8. Operador por tarefa** | 2 semanas | Lista "Hoje" única, ficha da proposta em abas, fila com filtros salvos, Cobrança e Dinheiro com abas | Analista decide sem sair de Análise |
| **9. Cobrança ampliada** | 2 a 3 semanas | Negativação e protesto (se aprovados), exportação para assessoria, exportação contábil | Depende de contrato com birô e parecer jurídico |
| **10. Robustez contínua** | contínuo | Fila do webhook, retry do Asaas, índices, retenção de tabelas, métricas, separar o banco quando o volume pedir | Alertas de fila e latência ativos |
| **Depois, com demanda** | — | Conectores de ERP (porta 6), Open Finance, fidelidade, cobrança por ligação | Cada um com decisão de produto e custo aprovado |

Total até a fase 8: cerca de 4 a 5 meses com 1 desenvolvedor, ou cerca de 2,5 meses com 2 desenvolvedores em trilhas separadas (A: fases 2, 4 e 7; B: fases 1, 3, 5 e 8). Estimativa a partir do tamanho do código, sem medição.

### C.1 Regras para executar sem quebrar

- Cada fase com migration própria, teste SQL de isolamento entre duas unidades e backup antes de aplicar em produção (`AGENTS.md`).
- URLs antigas continuam funcionando.
- Toda nova tabela com RLS; toda gravação conferindo papel no servidor.
- Nada de resultado simulado: integração sem credencial mostra "não configurada".
- Publicação pelo processo atual (build local e imagem por cópia na VPS), sem GitHub Actions.

---

## Decisões do dono do produto

1. **Importação:** começar por planilha e NF-e (recomendado) ou já pela API?
2. **Limite disponível:** o cliente bom pagador pode comprar de novo dentro de um limite sem reenviar documentos, com decisão humana ou aprovação automática opcional?
3. **Negativação e protesto:** a CredMaisPay quer registrar inadimplentes? Precisa de contrato com birô e parecer jurídico.
4. **Link de aceite automático** logo após a aprovação?
5. **ERPs:** quais sistemas as lojas atuais usam (para escolher os conectores)?
6. **Open Finance e fidelidade:** entram no plano ou ficam para depois?
7. **Jurídico:** conferir CET, IOF e desconto da quitação antecipada para o tipo de credor da CredMaisPay/Ágil.
