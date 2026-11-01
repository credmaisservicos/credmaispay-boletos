# Contratos e documentos jurídicos — CredMaisPay Boletos

> **Minutas para revisão.** Estes textos foram redigidos a partir do funcionamento real do sistema e da
> legislação brasileira, mas não substituem um advogado inscrito na OAB. Antes de usar com clientes e
> lojas, peça a revisão de um profissional (direito do consumidor, bancário/regulatório e LGPD) e
> ajuste os campos entre colchetes `[ ]`.

## Documentos

| Arquivo | Para quem | Onde entra no sistema |
|---|---|---|
| [01-contrato-crediario-cliente.md](01-contrato-crediario-cliente.md) | Cliente final | Política de crédito → Contrato do cliente (aceite pelo link do cliente) |
| [02-contrato-parceria-loja.md](02-contrato-parceria-loja.md) | Loja parceira | Assinado na adesão da loja (fora do sistema ou por assinatura eletrônica) |
| [03-termos-de-uso.md](03-termos-de-uso.md) | Lojas, equipe e clientes | Link no rodapé do login e do portal do cliente |
| [04-politica-de-privacidade.md](04-politica-de-privacidade.md) | Todos (LGPD) | Link no rodapé, no portal e na ficha |
| [05-autorizacao-analise.md](05-autorizacao-analise.md) | Cliente final | Lida pela loja ao cliente antes de marcar a autorização na ficha |
| [06-termo-acordo-renegociacao.md](06-termo-acordo-renegociacao.md) | Cliente em atraso | Assinado/aceito ao fazer um acordo |
| [07-termo-responsabilidade-acesso.md](07-termo-responsabilidade-acesso.md) | Equipe CredMaisPay e funcionários das lojas | Aceito no primeiro acesso |

## Parecer: dois pontos que precisam ser resolvidos antes de operar

### 1. Quem é o credor (risco regulatório)

Conceder empréstimo ou financiamento a terceiros, cobrando juros, é atividade privativa de
instituição financeira autorizada pelo Banco Central (Lei 4.595/1964, art. 17). Exercê-la sem
autorização é crime (Lei 7.492/1986, art. 16). Há três estruturas possíveis:

| Estrutura | Como funciona | Situação |
|---|---|---|
| **A. Crediário da loja (recomendada para começar)** | A **loja vende a prazo** e é a credora. A CredMaisPay é **administradora do crediário**: analisa, emite os boletos como mandatária, cobra e repassa. Remuneração paga pela loja (setup, mensalidade, comissão e taxa de administração). | É a estrutura destas minutas e a que mais se aproxima do sistema hoje (a loja só recebe quando o cliente paga, ou seja, o risco de inadimplência é da loja). |
| B. CredMaisPay compra os recebíveis | A loja vende a prazo e **cede** as parcelas à CredMaisPay (cessão de crédito, CC art. 286), que passa a ser credora e assume o risco. | Possível como fomento mercantil, mas exige ajuste no sistema (pagar a loja na venda) e contrato de cessão. |
| C. Instituição financeira parceira | Uma financeira/SCD concede o crédito; a CredMaisPay atua como correspondente (Res. CMN 4.935/2021). | Única forma de cobrar juros acima dos limites civis. Exige contrato com a instituição. |

**O texto atual do carnê diz que a CredMaisPay é a "credora".** Na estrutura A, troque para
"administradora/mandatária" (as minutas já fazem isso) e mantenha a loja como vendedora e credora.

### 2. Valor do acréscimo (risco de juros abusivos)

Quem não é instituição financeira está sujeito à Lei de Usura (Decreto 22.626/1933): juros
remuneratórios limitados a 12% ao ano, e a jurisprudência do STJ considera a diferença entre preço à
vista e a prazo como juros quando cobrada por empresa fora do sistema financeiro. As taxas padrão
configuradas hoje (12,99% por parcela no mensal) resultam em **custo efetivo de dezenas de por cento
ao mês**, muito acima desse limite.

Antes de vender:
- **ou** reduza o acréscimo para que o custo efetivo anual fique dentro do limite legal (o contrato
  agora mostra a taxa efetiva mensal e anual calculada pelo sistema);
- **ou** opere pela estrutura C, com uma instituição financeira autorizada.

Multa (até 2%, CDC art. 52 §1º) e juros de mora (1% ao mês) já estão dentro do limite no sistema.

## O que a lei exige no contrato do cliente (e onde está)

| Exigência | Base legal | Na minuta 01 |
|---|---|---|
| Preço à vista, valor financiado, taxa efetiva mensal e anual, total a prazo, número e periodicidade das parcelas | CDC art. 52; art. 54-B | Cláusula 2 (preenchida pelo sistema) |
| Multa até 2% | CDC art. 52 §1º | Cláusula 5 |
| Pagamento antecipado com redução proporcional de juros | CDC art. 52 §2º | Cláusula 6 |
| Destaque das cláusulas que limitam direitos; letra legível (mín. corpo 12) | CDC art. 54 §§3º e 4º | Cláusulas em CAIXA ALTA e PDF em fonte 10–12 (rever) |
| Nome e endereço do fornecedor e do intermediário | CDC art. 54-B, V | Cabeçalho |
| Cópia do contrato ao consumidor | CDC art. 54-D, III | PDF no portal do cliente |
| Cobrança sem constrangimento | CDC art. 42 | Cláusula 7 |
| Avisar antes de negativar | CDC art. 43 §2º; Súmula 359 STJ | Cláusula 8 |
| Arrependimento em 7 dias quando a venda for fora da loja | CDC art. 49 | Cláusula 9 |
| Tratamento de dados com base legal e finalidade | LGPD arts. 7º e 9º | Cláusula 11 e minuta 04 |

## Validade do aceite eletrônico

O aceite pelo link do cliente (nome digitado, data, IP, navegador e o código SHA-256 do texto) é
assinatura eletrônica simples, aceita entre particulares (MP 2.200-2/2001, art. 10 §2º; Lei
14.063/2020, art. 4º, I). Para reforçar a prova, mantenha também a verificação do cliente por código
no celular e guarde os registros pelo prazo de prescrição (5 anos, CC art. 206 §5º, I).

## Checklist antes de usar

- [ ] Advogado revisou as 7 minutas e a estrutura (A, B ou C).
- [ ] Acréscimo ajustado ao limite legal ou instituição financeira parceira contratada.
- [ ] Contato no carnê preenchido (razão social e CNPJ da CredMaisPay aparecem no contrato).
- [ ] Cadastro completo das lojas (CNPJ/CPF e endereço aparecem no contrato).
- [ ] Encarregado de dados (DPO) nomeado e e-mail de privacidade publicado.
- [ ] Contrato do cliente salvo em Política de crédito (gera uma versão; os aceites guardam a versão).
