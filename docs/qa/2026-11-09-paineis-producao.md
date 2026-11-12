# QA real dos painéis — 9 de novembro de 2026

## Resultado

Testes realizados no aplicativo de produção, pelo navegador Orca, com duas lojas e dez contas temporárias de QA. Não foi encontrada falha funcional bloqueante nas ações executadas. A limpeza final foi confirmada; a loja real permaneceu com o mesmo hash cadastral. Não houve alteração de código, migration ou deploy nesta rodada.

Versão testada: `85f86e4232cdc8a9097990c2c44a0bb1d6a4249e`.

## Cobertura por painel

| Painel/perfil | Execução e resultado |
| --- | --- |
| Loja responsável | Login nativo, aceite dos termos da loja QA, formulário em etapas, cálculo de três parcelas, seis uploads reais ao Storage privado, consentimento de teste, envio e acompanhamento da decisão. Proposta de R$ 900,00, sem entrada, em três parcelas de R$ 407,91; total de R$ 1.223,73. Navegação em 34 telas, sem erro visível ou largura excedente detectados na varredura. |
| Gerente | Login, solicitações, clientes, repasses e nova proposta disponíveis. Administração de equipe redireciona para o início. |
| Vendedor da loja | Login e acesso a clientes e propostas. Repasses redirecionam com aviso de permissão; administração da equipe também não fica disponível. |
| Caixa | Login e leitura das telas previstas, incluindo repasses. Nova proposta redireciona com aviso de permissão; administração da equipe indisponível. |
| Analista | Login, proposta aparecendo na fila, abertura do documento, nota interna e aprovação humana pela interface. A decisão foi confirmada no banco e exibida na loja. As imagens sintéticas receberam avisos de ilegibilidade da pré-checagem de IA; isso não impediu o envio nem a decisão humana. |
| Financeiro | Login e leitura de cobrança, repasses, conciliação e relatórios. Checklist de crédito desabilitado. Baixa manual sintética de R$ 407,91 pela interface, com uma única parcela paga e um repasse pendente de R$ 285,00: principal de R$ 300,00 menos R$ 15,00 de comissão. |
| Administrador | Login, configurações, lojas, equipe de rua e auditoria. Estorno da baixa pela interface: repasse cancelado, sem tentativa de transferência bancária. Cancelamento posterior da venda QA e desativação das lojas pelas funções suportadas de operação. |
| Cliente | Login nativo por link descartável preparado como fixture, compra e parcelas reais do QA, aceite do contrato pela interface, confirmação de uma parcela paga e duas a vencer, saldo de R$ 815,82 após a baixa. Navegação em 13 telas. Verificação visual em viewport móvel de 390 × 844, sem transbordamento horizontal detectado. |
| Vendedor de rua | Login e envio de ficha sintética para a loja QA. Confirmação exibida na tela. Nome terminado em `QA` usa a regra existente que evita a mensagem automática desse fluxo. |
| Coordenador de rua | Login, equipe, nova ficha e listagem da ficha enviada pelo vendedor da própria equipe. |
| Segunda loja QA | Login, lista de clientes isolada e recusa ao abrir a proposta da primeira loja: página não encontrada. Documento privado da primeira loja respondeu HTTP 404 no navegador da segunda. |

## Limites da execução

- A criação da venda foi executada pela função real `complete_sale`, com sessão autenticada da loja QA. Essa etapa não foi clicada no formulário de conclusão da venda, para evitar o envio de boas-vindas ao telefone sintético. As etapas seguintes de compra, contrato, baixa e estorno foram exercitadas na interface real.
- O link de login do cliente foi criado como fixture e consumido pelo fluxo nativo. Não foi homologada a entrega de OTP ou link por WhatsApp/e-mail.
- Não foram executados Pix, emissão bancária, transferências, consultas pagas de bureau ou envios manuais de cobrança. A execução não homologa essas integrações.
- A navegação em telas não prova todos os botões e combinações de filtros. Não foram testados câmera física, aparelho móvel físico, funcionamento offline, passkeys ou MFA.
- Um caminho administrativo inexistente (`/operador/usuarios`) foi tentado pelo harness e corretamente exibiu 404. Ele não foi identificado como link quebrado do produto e não foi contado como funcionalidade aprovada.
- Duas ocorrências do harness foram corrigidas: contato da fixture divergente de uma sessão já criada; espera por `h1` em um painel de rua cuja estrutura usa outro nível de título. Não exigiram alterações no aplicativo.

## Limpeza e preservação

A primeira limpeza de banco foi revertida pela proteção de contratos aceitos. A revisão automática recusou desativar gatilhos com a autorização genérica de QA. O usuário então autorizou expressamente: “Autorizar exclusão definitiva apenas deste QA”.

A remoção definitiva verificou os IDs, nomes, e-mails e vínculo da venda às lojas sintéticas. O ajuste de manutenção ficou limitado à conexão e à transação de limpeza; a configuração foi restaurada antes do commit. Nenhuma definição de trigger, constraint ou política foi alterada. A proteção de contratos aceitos permaneceu habilitada na conferência final.

Resultado final verificado:

- Seis objetos removidos pelo Storage API, apenas nos caminhos exatos registrados.
- Zero registros restantes nos predicados de QA e seus relacionamentos: proposta, venda, parcelas, contrato, ficha de rua, repasse, recibos, trabalhos de notificação, metadados, auditoria e memberships do teste.
- Dez usuários excluídos pelo Auth nativo e zero sessões desses usuários.
- As duas sessões do cliente foram identificadas pelo token da fixture ou pela correspondência exata entre criação da sessão e consumo do link; somente esses IDs foram removidos. Não foram coletados cookies.
- Uma loja permaneceu no banco, com hash cadastral idêntico ao anterior.
- Arquivo local de senhas/tokens do QA removido; o manifesto final guarda apenas identificadores e dados sintéticos.
- Aplicação `healthy`, imagem do mesmo commit preservada e HTTP 200 nos acessos cliente, loja e operador.
- Sem WSL e sem Docker Desktop local.

## Evidências privadas

Diretório ignorado pelo Git: `.superpowers/panel-qa-20261109/`.

Principais arquivos: `before.json`, `manifest.json`, `store-submitted.json`, `store-summary.json`, `customer-summary.json`, `financial-proof.json`, `customer-after-payment.json`, `customer-mobile.png`, `coordinator-team-result.json`, `cross-store-document.json`, `reversal-proof.json`, `cleanup-preview.json`, `cleanup-authorized.sql`, `database-cleanup.log`, `storage-cleanup.json`, `auth-cleanup.json` e `after.json`.