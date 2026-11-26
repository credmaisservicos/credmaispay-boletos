# Prompt para o Codex — contratos e aceite das lojas

Copie tudo abaixo da linha e envie ao Codex, aberto na raiz do worktree `implementacao-auditoria-20261125`. Pode ser enviado sozinho ou depois do `docs/PROMPT-CODEX.md`.

---

Você vai redigir, em versão final e pronta para uso, todos os contratos e termos que uma loja assina ao fechar com a CredMaisPay, e implementar no sistema o aceite eletrônico desses documentos. Os textos são publicados pelo sistema e aceitos pelas lojas sem etapa externa de revisão, então precisam sair completos, coerentes com o funcionamento real do produto e corretos em cada número, prazo e regra.

## 1. Leia antes

1. `AGENTS.md` (regras do projeto, prevalecem sobre este prompt) e `PRODUCT.md` (modelo de negócio vigente).
2. `docs/PLANO-MESTRE-CODEX.md` e `docs/prompts-entrega/STATUS.md`.
3. `docs/contratos/` inteiro, incluindo o arquivo das minutas antigas, e `docs/legal/evidencias-aceite-eletronico.md`.
4. O código que define cada regra citada nos contratos. **Todo número, prazo e regra do contrato deve sair do código ou do banco, não da memória.** Antes de escrever cada cláusula, localize a fonte:
   - tarifas, comissão, dias grátis, bloqueio por adesão: `generate_monthly_fees`, `private.store_is_blocked`, `src/app/actions/fees.ts`, `platform_settings`, colunas `commission_rate_bps`, `monthly_fee_cents`, `billing_start_on` de `stores`;
   - antecipação: `store_payouts`, `approve_store_advance`, `src/app/api/cron/repasses/route.ts`, regra de nascimento após aceite e entrada;
   - estorno e cancelamento: `cancel_sale`, `cancel_advance_with_sale`, `src/lib/bank/sale-cancellation.ts`;
   - Pix de recebimento e troca: `payout_pix_key`, `payout_pix_key_type`, F4-04 e F15-14 do plano;
   - conferência no balcão: `counterAcceptContract` (`src/app/actions/store-tools.ts`), identidade (`/identidade/[token]`), autorização de análise;
   - matriz e filiais: `parent_store_id`, `store_branch_access`, `docs/multiple-units.md`;
   - venda B2B: `company_buyer`, `company_rep_verification`;
   - dados da empresa: `platform_settings.beneficiary_legal_name`, `beneficiary_cnpj`, `beneficiary_address`, `support_email` e `support_phone`, gravados por `set_beneficiary_contact`;
   - dados da loja: `store_signup_requests` e `stores` (razão social, CNPJ ou CPF, endereço, responsável).
   Se uma regra necessária ao contrato não existir no código (por exemplo, prazo de envio da antecipação ou prazo de contestação), use o valor que o `PRODUCT.md` define; se nenhum dos dois definir, implemente a regra no sistema na mesma entrega (configurável pelo operador, com padrão documentado) e cite-a no contrato como "conforme configurado na plataforma e informado no Anexo I".

## 2. Regras de redação

- Português do Brasil, claro e direto. Frases curtas. Cada cláusula com título. Numeração `1`, `1.1`, `1.2`.
- Use sempre os termos do glossário do plano (§9.1): **Solicitação**, **Antecipação**, **Envio da entrada**, **Unidade**, **Matriz**, **Filial**. Defina cada termo técnico na cláusula de definições.
- Nenhum campo em branco ou entre colchetes no texto final. Dados variáveis usam variáveis do sistema no formato `{{empresa.razao_social}}`, `{{empresa.cnpj}}`, `{{empresa.endereco}}`, `{{empresa.email_suporte}}`, `{{empresa.telefone_suporte}}`, `{{loja.razao_social}}`, `{{loja.documento}}`, `{{loja.endereco}}`, `{{responsavel.nome}}`, `{{responsavel.cpf_mascarado}}`, `{{unidade.nome}}`, `{{anexo1.*}}`, `{{aceite.data}}`, `{{documento.versao}}`. O renderizador recusa publicar se alguma variável não tiver valor.
- Cite somente leis que existem e com o artigo correto. Lista permitida: Código Civil (Lei 10.406/2002); Código de Defesa do Consumidor (Lei 8.078/1990); LGPD (Lei 13.709/2018); MP 2.200-2/2001, art. 10, §2º; Lei 14.063/2020; Lei 12.846/2013 (anticorrupção); Lei 9.613/1998 (lavagem de dinheiro); Marco Civil da Internet (Lei 12.965/2014). Não cite número de artigo de que não tenha certeza: nesse caso, cite só a lei.
- Valores comerciais (setup, mensalidade, comissão, prazos) nunca fixos no corpo do contrato: ficam no Anexo I, preenchido pelo sistema para cada unidade.
- O contrato descreve o produto como ele funciona no `PRODUCT.md`: a credora do cliente final é a empresa indicada em `{{empresa.razao_social}}`, a loja é a vendedora, a antecipação é única por venda e o risco de inadimplência do cliente é da credora, salvo fraude ou descumprimento da loja. Não escreva nada que contradiga o sistema.
- Não prometa o que o sistema não faz (por exemplo, "aprovação garantida", "antecipação em minutos").
- As minutas antigas de `docs/contratos/` descrevem outro modelo (loja credora, repasse por parcela). Mova-as para `docs/contratos/arquivo-modelo-antigo/` com uma nota no `README.md` explicando a substituição. Não apague.

## 3. Documentos a escrever (em `docs/contratos/lojas/`)

Cada documento em Markdown, com cabeçalho: título, versão (`1.0`), data de vigência `{{documento.vigencia}}` e partes.

### 3.1 `01-contrato-credenciamento.md` — Contrato de Credenciamento e Parceria Comercial

Cláusulas obrigatórias, nesta ordem:
1. **Partes**: credora (`{{empresa.*}}`) e loja (`{{loja.*}}`), representada por `{{responsavel.*}}`.
2. **Definições**: Plataforma, Painel da Loja, Unidade, Matriz, Filial, Cliente, Solicitação, Análise, Venda, Contrato do Cliente, Entrada, Parcela, Antecipação, Comissão, Setup, Mensalidade, Envio da entrada, Chave Pix de recebimento, Anexos.
3. **Objeto**: credenciamento da loja para oferecer aos seus clientes a compra a prazo financiada pela credora, por meio da plataforma.
4. **Papéis**: a credora analisa e decide cada solicitação, contrata com o cliente, emite e cobra as parcelas; a loja vende, entrega, responde por produto, garantia e troca.
5. **Análise de crédito**: decisão exclusiva da credora, tomada por pessoa; a loja não tem direito a aprovação; o parecer automático é apoio interno; prazo de validade da aprovação conforme configurado.
6. **Obrigações da loja**: veracidade dos dados; conferência do documento original e do rosto do cliente; autorização do cliente antes de enviar a solicitação; aceite no balcão só com o código enviado ao cliente; proibição de cobrar, receber ou dar desconto nas parcelas; proibição de vender ao cliente bens diferentes dos informados; informar cancelamento, devolução ou não entrega em até 2 dias úteis; manter cadastro e conta de recebimento atualizados; seguir o Anexo III.
7. **Obrigações da credora**: manter a plataforma disponível, analisar dentro do horário de atendimento configurado, emitir e cobrar, pagar a antecipação nas condições do Anexo II, prestar suporte pelos canais `{{empresa.email_suporte}}` e `{{empresa.telefone_suporte}}`.
8. **Remuneração**: setup, mensalidade por unidade ativa, comissão sobre o valor do produto, conforme Anexo I; período grátis; forma de pagamento; bloqueio da unidade por setup em atraso conforme regra do sistema (só a unidade, vendas já feitas continuam); o que acontece com mensalidade em atraso conforme regra vigente no sistema.
9. **Antecipação**: remissão ao Anexo II.
10. **Estorno e compensação**: casos (cancelamento antes da entrega, devolução, não entrega, fraude ou documento falso aceito sem conferência, descumprimento do Anexo III); forma (compensação em antecipações futuras ou pagamento por Pix em até 5 dias úteis após aviso); direito de contestação pelo painel.
11. **Risco de inadimplência**: é da credora; exceções: fraude, documento falso, descumprimento do Anexo III ou venda não entregue.
12. **Matriz e filiais**: cada unidade adere pelo Termo de Adesão; cada unidade paga a própria mensalidade; antecipação ao Pix da matriz quando configurado; responsabilidade da matriz pelas filiais que administra.
13. **Dados pessoais**: remissão ao Anexo IV.
14. **Uso da plataforma e API**: remissão ao Anexo V.
15. **Confidencialidade**: dados, condições comerciais e informações técnicas; vigência durante o contrato e por 5 anos após.
16. **Marca e materiais**: uso do nome e dos materiais de divulgação da credora só enquanto credenciada e conforme orientações do painel; nenhuma parte usa a marca da outra fora disso.
17. **Integridade**: anticorrupção (Lei 12.846/2013) e prevenção à lavagem de dinheiro (Lei 9.613/1998): dever de recusar e comunicar operação suspeita.
18. **Alterações**: tarifas e termos podem mudar com aviso de 30 dias pelo painel e e-mail; a loja aceita pelo painel ou pede o encerramento sem multa antes da vigência.
19. **Prazo e encerramento**: prazo indeterminado; encerramento por qualquer parte com 30 dias de aviso; encerramento imediato por fraude, falta grave ou descumprimento repetido do Anexo III; efeitos (cobrança das vendas já feitas continua, antecipações devidas são pagas, compensações pendentes seguem, acesso de consulta por 90 dias, termo de encerramento).
20. **Responsabilidade**: cada parte responde pelos próprios atos; a credora não responde por produto, entrega ou garantia; nenhuma parte responde por lucros cessantes, salvo dolo.
21. **Comunicações**: pelo painel e pelos e-mails cadastrados; a loja mantém e-mail e telefone atualizados.
22. **Assinatura eletrônica**: aceite no painel com código enviado ao responsável, válido entre as partes (MP 2.200-2/2001, art. 10, §2º; Lei 14.063/2020); evidências registradas; cópia em PDF enviada por e-mail.
23. **Disposições gerais**: tolerância não é renúncia; nulidade parcial não afeta o restante; anexos fazem parte do contrato; em conflito, o Anexo I prevalece sobre materiais comerciais e o contrato prevalece sobre os demais anexos, salvo o Anexo I quanto a valores.
24. **Foro**: comarca da sede da credora (`{{empresa.endereco}}`).

### 3.2 Anexos

| Arquivo | Conteúdo obrigatório |
| --- | --- |
| `02-anexo-I-condicoes-comerciais.md` | Tabela preenchida pelo sistema: unidade, segmento, setup, mensalidade, dias grátis, comissão (%), prazo da antecipação, chave Pix de recebimento (tipo e valor mascarado, titular), venda B2B habilitada, horário de atendimento da análise, data de vigência. Frase final: "Estes valores prevalecem sobre qualquer material comercial." |
| `03-anexo-II-antecipacao.md` | Quando nasce (contrato do cliente aceito e entrada paga ou dispensada); valor (venda menos comissão; tarifas do provedor de pagamento não são descontadas da loja); aprovação pelo financeiro; prazo de envio; agrupamento por dia só adia; destino (chave Pix conferida, de titularidade da loja ou da matriz); troca da chave (pedido pelo painel, confirmação por código, aviso, prazo para contestar antes da primeira antecipação na nova chave); não há antecipação por parcela paga; contestação de valor (prazo e canal); estorno e compensação (remissão à cláusula 10 do contrato); consulta de cada antecipação e comprovante no painel |
| `04-anexo-III-conferencia-e-fraude.md` | Passo a passo do balcão, numerado, exatamente como o sistema funciona: documento original com foto; conferência do rosto; CPF e celular do próprio cliente; leitura da autorização de análise; envio dos documentos exigidos; aceite com código enviado ao cliente; conferência de identidade por selfie quando exigida. Vedações: cadastro de terceiro, documento de outra pessoa, compra para terceiro, divisão de uma compra em várias solicitações. Venda B2B: conferência dos poderes do representante (contrato social ou procuração). Guarda de evidências pela plataforma. Consequências: estorno, suspensão da unidade, encerramento |
| `05-anexo-IV-dados-pessoais.md` | Papéis por finalidade: análise de crédito, contratação e cobrança (credora controladora); atendimento e venda no balcão (loja controladora); uso da plataforma pela loja (credora operadora dos dados de gestão da loja). Bases legais por finalidade (LGPD). Dados tratados. Fornecedores que tratam dados em nome da credora (provedor de pagamento, provedores de IA para análise de documentos, e-mail, WhatsApp, rede de entrega de conteúdo, hospedagem), com a regra de que resultado de consulta de crédito não é enviado à IA. Transferência internacional. Segurança exigida da loja: conta pessoal por pessoa, verificação em duas etapas para o responsável, não compartilhar senha, não exportar ou fotografar dados sem necessidade. Proibição de usar dados de clientes do crediário para outra finalidade. Incidente: aviso em até 48 horas. Pedidos dos titulares: canal e prazo de resposta. Retenção e eliminação conforme a política de retenção da plataforma. Fim do contrato: devolução ou eliminação |
| `06-anexo-V-plataforma-e-api.md` | Contas e perfis; responsabilidade pelos acessos; importação de clientes e produtos (a loja garante base legal e veracidade; clientes importados não recebem mensagens de marketing sem consentimento); chaves de API (sigilo, exibição única, revogação, limites do plano, suspensão por abuso); webhooks (HTTPS, assinatura); ambiente de testes; disponibilidade e manutenção programada com aviso; nova versão da API com aviso de 90 dias |
| `07-anexo-VI-venda-b2b.md` | Compradora pessoa jurídica; contrato no CNPJ da compradora; representante com poderes conferidos pela loja e pela análise; responsabilidade da loja pela conferência dos poderes; mesma antecipação das demais vendas |

### 3.3 Termos

| Arquivo | Conteúdo obrigatório |
| --- | --- |
| `08-termo-adesao-unidade.md` | A unidade adere ao Contrato de Credenciamento aceito pelo titular ou pela matriz; Anexo I próprio; vínculo com a matriz; destino da antecipação; responsável da unidade; data |
| `09-termo-responsabilidade-acesso.md` | Para cada pessoa da equipe da loja e cada operador: uso pessoal da conta, sigilo, verificação em duas etapas quando exigida, proibição de exportar, copiar ou fotografar dados sem necessidade, aviso imediato de perda do aparelho ou da senha, consequências |
| `10-texto-tela-aceite.md` | Texto curto da tela: o que está sendo aceito, em até 7 tópicos simples; valores do Anexo I; links para cada documento; declaração "Declaro que tenho poderes para representar `{{loja.razao_social}}`"; caixa "Li e aceito o Contrato de Credenciamento e seus anexos"; aviso de que o aceite com o código vale como assinatura e de que uma cópia em PDF será enviada ao e-mail cadastrado |
| `11-aviso-alteracao.md` | Modelo de e-mail, mensagem de WhatsApp e faixa do painel: o que muda (tabela antes e depois), data de vigência (mínimo 30 dias), direito de encerrar sem multa, botão para aceitar |
| `12-termo-encerramento.md` | Data do encerramento, quem pediu, vendas e antecipações pendentes, compensações pendentes, acesso de consulta por 90 dias, eliminação ou devolução de dados, quitação recíproca do que não estiver pendente |
| `00-README.md` | Índice: cada documento, quem aceita, quando, onde aparece no sistema e qual variável do sistema preenche cada dado |

## 4. Implementação no sistema

Atrás da flag `store_terms` (F14-01), em modo piloto. Siga o fluxo de trabalho do `docs/PROMPT-CODEX.md` (teste, commit por tarefa, `STATUS.md`).

| ID | Tarefa | Pronto quando |
| --- | --- | --- |
| F16-01 | Tabelas `store_terms_documents` (tipo, versão, título, corpo em Markdown, hash SHA-256, vigente a partir de, publicado por) e `store_terms_acceptances` (unidade, documento, versão, hash aceito, texto renderizado e hash, Anexo I renderizado e hash, pessoa, CPF mascarado, declaração de poderes, IP de `cf-connecting-ip`, user agent, data e hora, nível da sessão `aal`, id do PDF). RLS: só o operador admin publica; a unidade lê os próprios aceites; aceite só por RPC; documento publicado é imutável | Teste SQL de imutabilidade e isolamento entre unidades |
| F16-02 | Renderizador: substitui as variáveis `{{...}}` com os dados do sistema; recusa publicar ou aceitar se faltar valor; mesmo texto na tela, no PDF e no hash | Teste unitário com variável ausente |
| F16-03 | Publicação pelo operador admin em Configurações › Contratos da loja: carrega os arquivos de `docs/contratos/lojas/`, mostra a diferença para a versão anterior, define a vigência, exige confirmação por código e segunda aprovação | Teste de publicação e de bloqueio sem segunda aprovação |
| F16-04 | Aceite no cadastro e no primeiro acesso do responsável: tela com o texto de `10-texto-tela-aceite.md`, documentos completos abertos em gaveta, declaração de poderes, caixa de aceite e código enviado ao celular e ao e-mail do responsável (padrão de `src/app/actions/customer-contacts.ts`). Substitui o checkbox de `src/components/store-registration-form.tsx`. Sem aceite vigente, a unidade não envia solicitações | e2e do cadastro com aceite; teste de bloqueio sem aceite |
| F16-05 | Comprovação de poderes: upload do contrato social ou procuração (bucket privado, regras de upload existentes) e conferência pelo operador no credenciamento | Teste do upload e da conferência |
| F16-06 | Termo de adesão para cada nova unidade ou filial, com o Anexo I da unidade; a matriz vê os aceites das filiais | Teste com matriz e duas filiais |
| F16-07 | Nova versão: aviso pelo modelo `11-aviso-alteracao.md` (e-mail, WhatsApp, faixa) com 30 dias; aceite pelo painel ou pedido de encerramento; após a vigência sem aceite, a unidade não envia novas solicitações (vendas existentes seguem) | Teste de vigência |
| F16-08 | PDF com texto aceito, Anexo I, evidências e hash; enviado por e-mail; disponível em "Minha loja › Contratos" e na ficha da loja no operador (reaproveitar `src/lib/contracts/pdf.ts`) | PDF baixável; hash confere com o banco |
| F16-09 | Termo de responsabilidade de acesso no primeiro acesso de cada pessoa da equipe e de cada operador | Teste de primeiro acesso |
| F16-10 | Encerramento pelo operador com o termo `12-termo-encerramento.md`, bloqueio de novas solicitações, consulta por 90 dias, auditoria | Teste |
| F16-11 | Auditoria de publicação, aceite, recusa e encerramento em `audit_events`; relatório de aceites por versão com exportação auditada | Teste |
| F16-12 | Regras que os contratos citam e o sistema ainda não tem (prazo de envio da antecipação, prazo de contestação, compensação de estorno): implementar configuráveis, com padrão e teste | Cada regra citada tem fonte no código |
| F16-13 | Teste de coerência: um teste que lê os documentos publicados e falha se algum número fixo (percentual, valor em reais, prazo) aparecer no corpo fora do Anexo I, ou se alguma variável não existir no renderizador | Teste passa |
| F16-14 | Atualizar `PRODUCT.md` (aceite, reaceite, encerramento), `docs/contratos/README.md` e o Guia de uso da loja | Documentação coerente |

## 5. Entrega

1. Os 13 arquivos de `docs/contratos/lojas/`, sem campo em branco, com a lista de variáveis usadas e a fonte de cada regra (arquivo e função) num apêndice do `00-README.md`.
2. As tarefas F16-01 a F16-14 com teste e registro no `STATUS.md`.
3. `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test`, testes SQL e `pnpm.cmd build` passando, com as contagens.
4. Lista do que o operador precisa preencher no sistema antes de publicar (por exemplo, `beneficiary_*` e contatos de suporte vazios).
