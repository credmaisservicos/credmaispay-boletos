# Credenciamento de lojas

Versão 1.0. Vigência e partes constam no documento emitido para cada unidade.

| Documento | Quem aceita ou recebe | Quando e onde |
| --- | --- | --- |
| [Credenciamento](01-contrato-credenciamento.md) | Representante com poderes | Credenciamento e reaceite em Minha loja › Contratos |
| [Anexo I · Condições comerciais](02-anexo-I-condicoes-comerciais.md) | Representante da unidade | Junto ao credenciamento e à adesão de Filial |
| [Anexo II · Antecipação](03-anexo-II-antecipacao.md) | Representante da unidade | No aceite do credenciamento, consultável junto às condições comerciais |
| [Anexo III · Conferência e fraude](04-anexo-III-conferencia-e-fraude.md) | Representante da unidade | No aceite, com orientação à equipe de atendimento |
| [Anexo IV · Dados pessoais](05-anexo-IV-dados-pessoais.md) | Representante da unidade | No aceite e nas informações de privacidade |
| [Anexo V · Plataforma e API](06-anexo-V-plataforma-e-api.md) | Representante da unidade | No aceite e nas integrações habilitadas |
| [Anexo VI · Venda B2B](07-anexo-VI-venda-b2b.md) | Representante de unidade com B2B | No credenciamento ou na adesão com B2B habilitado |
| [Adesão de Unidade](08-termo-adesao-unidade.md) | Representante da Unidade | Na ativação de Unidade ou Filial, com Anexo I próprio |
| [Responsabilidade de acesso](09-termo-responsabilidade-acesso.md) | Funcionário da loja e operador | Primeiro acesso individual e mudança de versão |
| [Texto da tela de aceite](10-texto-tela-aceite.md) | Representante com poderes | Antes da confirmação por código |
| [Aviso de alteração](11-aviso-alteracao.md) | Responsável pela loja | Painel, e-mail e WhatsApp antes da vigência |
| [Encerramento](12-termo-encerramento.md) | Responsável pela loja e operador | Na formalização do encerramento e na consulta do histórico |

## Origem dos dados

| Variáveis | Origem |
| --- | --- |
| `empresa.razao_social`, `empresa.cnpj`, `empresa.endereco`, `empresa.email_suporte`, `empresa.telefone_suporte` | `platform_settings.beneficiary_legal_name`, `beneficiary_cnpj`, `beneficiary_address`, `support_email` e `support_phone`. A identificação da credora depende da D16. |
| `loja.razao_social`, `loja.documento`, `loja.endereco`, `responsavel.nome`, `responsavel.cpf_mascarado` | Cadastro aprovado em `store_signup_requests` e `stores`, com poderes conferidos na F16-05. O CPF fica mascarado no documento final. |
| `unidade.nome`, `unidade.matriz`, `unidade.credenciamento_versao` | Unidade ativa, `stores.parent_store_id` e versão vigente aceita pelo titular ou pela Matriz. A conferência de vínculos segue `docs/multiple-units.md`. |
| `anexo1.adesao`, `anexo1.mensalidade`, `anexo1.dias_gratis`, `anexo1.comissao`, `anexo1.prazo_bloqueio_adesao` | Condições da Unidade ou padrão da plataforma. A carência usa `billing_start_on` e a data local do cadastro. A cobrança segue `set_store_fees_with_setup` e `generate_monthly_fees`. O bloqueio de Setup segue `private.store_is_blocked` e `setup_block_days`. |
| `anexo1.segmento`, `anexo1.b2b`, `anexo1.horario_analise`, `anexo1.validade_aprovacao` | `stores.segment`, fluxo de compradora em `buyer_company`, horário e validade em `platform_settings`. |
| `anexo1.pix_tipo`, `anexo1.pix_mascarado`, `anexo1.pix_titular` | `private.store_terms_source_rows` confere chaves CPF e CNPJ pelo documento cadastrado do titular da Unidade ou da Matriz. Chaves de e-mail, telefone e aleatórias ainda dependem de prova de titularidade persistida. A chave vem mascarada. |
| `anexo1.prazo_antecipacao` | `PRODUCT.md` informa envio em até 24 horas. Nascimento e aprovação: `private.ensure_store_advance`, `approve_store_advance` e cron de repasses. `claim_store_payout_batches` aguarda o mínimo do lote configurado e ainda não aplica um prazo máximo. A regra para lotes abaixo do mínimo depende do Financeiro. |
| `anexo1.prazo_aviso_mudanca` | `private.store_terms_change_notice_days` fornece os 30 dias usados para validar a vigência e medir a antecedência dos avisos. |
| `anexo1.canal_contestacao` | Financeiro › Antecipações › Contestar antecipação. Abre no Suporte um chamado da unidade vinculado à antecipação, pela ação `openPayoutDispute` e pela função `open_payout_dispute`. |
| `anexo1.prazo_contestacao`, `anexo1.prazo_troca_pix`, `anexo1.prazo_aviso_devolucao`, `anexo1.prazo_devolucao_antecipacao`, `anexo1.prazo_sigilo`, `anexo1.prazo_encerramento`, `anexo1.prazo_consulta`, `anexo1.prazo_aviso_incidente`, `anexo1.prazo_aviso_api` | F16-12 deve prover valor e regra de aplicação em conjunto com F4-04, F4-05 e F16-07 a F16-10. A prévia do Anexo I mostra os campos pendentes. A preparação das ofertas exige todas as fontes do pacote. |
| `documento.versao`, `documento.vigencia`, `documento.hash`, `aceite.data`, `aceite.documentos_url`, `aceite.painel_url` | Versão, data, hash e rotas autorizadas da contratação. O hash impresso identifica o texto. O hash dos bytes do PDF é verificado separadamente no download. |
| `pessoa.nome`, `pessoa.funcao` | Usuário e função ativa na Unidade ou no painel do operador no momento do aceite. |
| `alteracao.resumo`, `alteracao.antes`, `alteracao.depois` | A entrega do aviso compara o Anexo I aceito com o da oferta publicada. O painel exibe a comparação de ambos os anexos e dos textos contratuais. |
| `encerramento.data`, `encerramento.solicitante`, `encerramento.vendas`, `encerramento.antecipacoes`, `encerramento.compensacoes` | Registro de encerramento F16-10 e saldo apurado antes de gerar o termo. |

## Regras por jornada

- Crédito e aceite do cliente usam o modelo de `PRODUCT.md`, `counterAcceptContract` e as rotas de contrato e identidade.
- Cancelamento da venda e suspensão do envio de valores usam `cancel_sale`, `private.cancel_advance_with_sale` e `src/lib/bank/sale-cancellation.ts`. A compensação posterior depende da F16-12.
- Vínculo de Matriz e Filial e separação por Unidade usam `store_branch_access` e `private.current_store_id()`.
- Dados pessoais, retenção, provedores e acesso ficam sob as regras de `PRODUCT.md`, do Anexo IV e de `docs/legal/evidencias-aceite-eletronico.md`.
- As variáveis reconhecidas e o hash do texto são conferidos em `src/lib/contracts/store-terms.ts`. A suíte `tests/store-terms-rendering.test.mjs` valida as variáveis e verifica valores comerciais fixos.

A D16 registra a empresa indicada pelo usuário. A publicação e o aceite real dependem das tarefas F16, da conferência cadastral e do papel da empresa na operação, além da validação do piloto. [Identificação da empresa](../README.md#identificação-da-credora-e-publicação)

## Dados que o operador precisa conferir para publicar

- Em Configurações › Contato, conferir `beneficiary_legal_name`, `beneficiary_cnpj`, `beneficiary_address`, `support_email` e `support_phone` contra o cadastro e os documentos da operação. Para a minuta, a entidade indicada na D16 é CREDMAIS SECURITIZADORA DE CREDITO S/A, CNPJ 67.859.471/0001-20.
- Em cada Unidade, conferir o documento, a razão social ou o nome do titular, o endereço e o nome, CPF, e-mail e celular do representante. Conferir os poderes de representação na documentação do credenciamento.
- Em condições comerciais, conferir adesão, mensalidade, carência, comissão, aprovação e entrega da antecipação. Conferir a titularidade do Pix e, para Filiais, a origem do destino de recebimento.
- Na publicação, conferir a comparação entre versões, a vigência e os avisos de alteração. A confirmação depende de dois operadores autorizados, conforme F16-03.

## Operação no painel

Em Configurações › Contratos da loja, o autor prepara as ofertas após conferir as condições de cada Unidade. O segundo administrador revisa a proposta. A preparação usa a versão dos modelos registrada na proposta e aplica o Anexo I da Unidade. Se os dados mudarem depois da preparação, o autor retira a proposta e registra outra.

Depois que a Matriz aceita a versão, o operador pode preparar a proposta de uma Filial do piloto na versão publicada, em **Adesão de filiais**. O responsável da Filial aceita o Termo de Adesão e seu Anexo I. A pessoa autorizada a administrar a rede acompanha os aceites em **Contratos das filiais** na aba da Matriz.

O painel indica a vigência prevista de uma alteração e exibe os textos anterior e seguinte. A próxima versão passa a valer para a Unidade na data publicada se os dois provedores aceitarem os avisos com antecedência suficiente. Com a versão vigente já aceita, a Unidade também pode assinar a próxima durante o aviso. A fila registra a resposta dos provedores. A entrega em conta real depende de homologação. A loja consegue registrar um pedido de encerramento na página de contratos. O operador consulta esse pedido na versão aceita pela Unidade.

Em uma versão publicada, o operador pode registrar a conferência do pedido com um código de sessão recente. A loja vê a data da conferência. O encerramento formal ainda depende da apuração das compensações de antecipações e de um acesso de consulta que preserve os dados autorizados por 90 dias. A suspensão comum da ficha de loja encerra o acesso à Unidade imediatamente.

Funcionários da Unidade e operadores confirmam o Termo de Responsabilidade depois da autenticação. O aceite usa a versão vigente para aquele acesso. Na página de uma versão publicada, administradores podem exportar a lista de aceites em CSV. A exportação registra a versão, o solicitante e a quantidade de linhas na auditoria.

## Cópia do aceite

Depois do aceite no piloto, a rotina de notificações prepara o PDF com o texto aceito, o Anexo I e as evidências. O download em Minha conta › Contratos da loja e na ficha da loja do operador usa a primeira cópia guardada. O cabeçalho `X-Contract-PDF-SHA256` permite conferir o arquivo com o hash calculado pelo banco.

O sistema envia essa mesma cópia ao endereço verificado no aceite. Uma tentativa sem confirmação pode ser repetida com a mesma chave por até 23 horas. O download continua disponível caso o e-mail não chegue. A configuração do Resend e a entrega na caixa de entrada precisam ser conferidas no piloto. [Idempotência no Resend](https://resend.com/changelog/idempotency-keys)
