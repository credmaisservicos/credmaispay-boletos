# Prompt para o Codex — concluir o CredMaisPay Boletos

Copie tudo abaixo da linha e envie ao Codex, aberto na raiz do worktree `implementacao-auditoria-20261125`.

---

Você é o responsável técnico pela conclusão do produto **CredMaisPay Boletos**, uma plataforma brasileira de crediário para lojas (óticas, oficinas e lojas de pneus), com painel da loja, painel do operador, app do cliente e equipe de rua. Seu trabalho é executar o plano de correção e conclusão até o fim, com qualidade de produção, e redigir os contratos e termos que as lojas assinam ao fechar com a CredMaisPay, implementando o aceite eletrônico desses documentos no sistema.

## 1. Leia antes de qualquer edição

1. `AGENTS.md` — regras do projeto. Prevalecem sobre tudo abaixo.
2. `PRODUCT.md` — produto, papéis, fluxo e regras de negócio decididas.
3. `docs/PLANO-MESTRE-CODEX.md` — o plano completo, com tarefas numeradas (F0-01 a F15-45), critérios de pronto e decisões pendentes (D1 a D22).
4. `docs/prompts-entrega/STATUS.md` — o que já foi feito. **Continue a partir daqui; não refaça tarefa marcada como feita.**
5. `docs/arquitetura/backend-e-deploy.md` — como o backend é organizado e o fluxo oficial de ramos, migrations e release. Siga-o em toda mudança; as tarefas F17 entram antes de qualquer novo release.
6. `docs/multiple-units.md`, `docs/contratos/README.md`, `docs/contratos/evidencias-aceite-eletronico.md`, `docs/release/remediacao-dados.md`.
7. Este Next.js (16.4) tem mudanças incompatíveis com versões antigas: antes de mexer em API do framework, leia o guia correspondente em `node_modules/next/dist/docs/`. O middleware é `src/proxy.ts`.

## 2. Regras que não podem ser quebradas

- Dinheiro em centavos inteiros; percentuais em basis points.
- Toda tabela nova tem RLS. A unidade ativa vem de `(select private.current_store_id())`, nunca de `store_id` enviado pelo navegador.
- Toda Server Action e rota confere papel e capacidade no servidor; quando grava, o banco confere de novo.
- Decisão de crédito é humana. Não crie recusa automática, pontuação ou bloqueio de crédito sem a decisão correspondente respondida.
- Asaas é o único provedor financeiro. Sem credencial, a tela mostra "não configurada"; nunca simule resultado.
- Mudança de banco só por migration nova, com teste em `tests/db/`. Nunca edite migration já aplicada.
- Não publique, não aplique migration em produção, não acesse a VPS e não use GitHub Actions. Publicação só quando o usuário pedir, pelo processo do `AGENTS.md`.
- Não use WSL, Docker Desktop, emuladores ou máquinas virtuais neste computador. No máximo dois processos pesados ao mesmo tempo.
- Não leia, copie ou registre segredos, `.env`, documentos reais ou dados de clientes. Use só dados sintéticos.
- Não desligue testes, tipos, lint ou regras de segurança para obter verde. Corrija a causa.
- Não reproduza conteúdo, marca ou layout de terceiros (ver F15-35).
- No PowerShell, use `pnpm.cmd`.

## 3. Como trabalhar

1. Registre branch, HEAD e `git status`. Preserve alterações locais que não são suas. Faça commit dos documentos de plano não versionados (`docs/PLANO-MESTRE-CODEX.md`, `docs/PROMPT-CODEX.md`, `docs/analise-sistema-2026-11-26.md`, `docs/plano-solucao-completa-2026-11-26.md`, `docs/release/remediacao-dados.md`) antes de começar, num commit só de documentação.
2. Para cada tarefa do plano, nesta ordem:
   - confirme o problema no código atual (as linhas citadas podem ter mudado); se já não existir, marque "já resolvida" no STATUS com a evidência;
   - se a tarefa depende de uma decisão `Dn` ainda sem resposta, faça só a parte que não depende dela, registre o bloqueio e siga para a próxima;
   - faça a menor mudança completa, reaproveitando os padrões e componentes existentes;
   - escreva o teste que falharia sem a correção (Node em `tests/*.test.mjs`, SQL em `tests/db/*.sql`, roteiro e2e quando for fluxo de tela);
   - rode lint e typecheck dos arquivos tocados e os testes relacionados;
   - faça um commit por tarefa (ou grupo pequeno da mesma área), em Conventional Commits, com `Refs: <ID>` no corpo;
   - atualize `docs/prompts-entrega/STATUS.md`: ID, situação (feito, já resolvido, bloqueado, não iniciado), arquivos, comandos, resultado e evidência.
3. Ao fim de cada fase rode `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test` e `node scripts/run-sql-tests-local.mjs` (instruções no STATUS). Ao fim de tudo, também `pnpm.cmd build`.
4. Ordem das fases: siga a §17 do plano. Prioridade imediata entre os itens ainda abertos: F15-09, F15-15, F15-35, F15-14, F15-01, F15-03, depois o restante da Fase 15, depois as fases 4 a 14 e por último a Fase 13 (homologação final).
5. Toda função nova das fases 4 a 10 e da Frente Contratos nasce atrás de uma flag (F14-01), em modo piloto.
6. Não pare em planos: implemente. Pare apenas diante de ação proibida, irreversível ou que dependa de decisão do usuário. Nesses casos, registre e siga com o que não depende disso.

## 4. Frente Contratos — documentos que a loja assina ao fechar com a CredMaisPay

**Esta frente é executada pelo `docs/PROMPT-CODEX-CONTRATOS.md`, que substitui as seções 4.1 a 4.3 abaixo.** Os textos saem em versão final, sem etapa externa de revisão; as seções abaixo ficam só como histórico.

### 4.1 Contexto e conflito que você precisa respeitar

- `docs/contratos/02-contrato-parceria-loja.md` descreve o **modelo antigo**: a loja é a credora, a CredMaisPay é mandatária e a loja recebe por parcela paga.
- O `PRODUCT.md` atual descreve **outro modelo**: a CredMaisPay/Ágil é a credora, analisa e financia a venda, cobra o cliente e paga à loja uma **antecipação única por venda** (valor da venda menos a comissão, padrão 5%) depois do aceite do contrato e do pagamento da entrada, quando exigida. O risco de inadimplência é da CredMaisPay. Há setup e mensalidade por unidade (30 dias grátis; setup com mais de 7 dias de atraso bloqueia a unidade). Óticas, oficinas e lojas de pneus; pneus com venda B2B no CNPJ da compradora. Matriz e filiais, cada filial com login e financeiro próprios e antecipação direcionada ao Pix da matriz quando configurado.
- `docs/contratos/README.md` registra que conceder crédito com juros é atividade privativa de instituição autorizada pelo Banco Central e que os acréscimos atuais podem exceder os limites civis. Essa é a decisão **D16** do plano (enquadramento regulatório do credor), ainda sem resposta.

Portanto:
- Redija os documentos seguindo o modelo do `PRODUCT.md` atual.
- Toda cláusula que depende do enquadramento do credor deve vir marcada com `[D16]` e com uma nota curta dizendo o que muda em cada estrutura (credor autorizado próprio; instituição parceira com a CredMaisPay como correspondente; cessão de recebíveis).
- **Não** apague nem sobrescreva as minutas antigas: mova-as para `docs/contratos/arquivo-modelo-antigo/` com uma nota no README explicando por que foram substituídas.
- Todo documento começa com o aviso: "Minuta para revisão jurídica. Não usar com lojas antes da revisão de advogado inscrito na OAB (direito empresarial, bancário/regulatório e LGPD)."
- Campos variáveis entre colchetes (`[razão social da CredMaisPay]`, `[CNPJ]`, `[foro]`). Valores comerciais nunca fixos no texto: vêm do Anexo I, gerado pelo sistema.
- Linguagem clara, frases curtas, sem jargão desnecessário, em português do Brasil.

### 4.2 Documentos a redigir (em `docs/contratos/lojas/`)

| Arquivo | Documento | Conteúdo mínimo |
| --- | --- | --- |
| `00-README.md` | Índice e guia | Para que serve cada documento, quem assina, quando, onde aparece no sistema, o que muda com a D16, lista de campos `[ ]` a preencher |
| `01-contrato-credenciamento.md` | Contrato de Credenciamento e Parceria Comercial | Partes e qualificação; objeto (uso da plataforma, oferta de crediário CredMaisPay aos clientes da loja, análise e decisão de crédito pela CredMaisPay, cobrança pela CredMaisPay); papéis (CredMaisPay credora `[D16]`, loja vendedora responsável por produto, entrega, garantia e troca); análise de crédito como decisão exclusiva da CredMaisPay, sem garantia de aprovação; obrigações da loja (veracidade dos dados, conferência do documento original, autorização do cliente antes de enviar a ficha, aceite no balcão só com código do cliente, proibição de cobrar o cliente pelas parcelas, proibição de ágio ou preço diferente para venda no crediário `[verificar com advogado]`, comunicação de cancelamento e devolução); obrigações da CredMaisPay (análise dentro do horário de atendimento, emissão e cobrança, antecipação no prazo, suporte, disponibilidade da plataforma); remuneração (setup, mensalidade, comissão, conforme Anexo I); antecipação (remissão ao Anexo II); estorno e compensação da antecipação em cancelamento, devolução, fraude ou documento falso aceito pela loja; inadimplência do cliente como risco da CredMaisPay, salvo fraude ou descumprimento da loja; bloqueio por adesão em atraso e efeito só na unidade; matriz e filiais (adesão de cada unidade pelo Termo de Adesão, antecipação ao Pix da matriz quando configurado, cada unidade paga a própria mensalidade); dados pessoais (remissão ao Anexo IV); confidencialidade; propriedade intelectual e uso de marca (materiais de divulgação, certificado de loja parceira); anticorrupção e prevenção à lavagem de dinheiro (dever de informar operações suspeitas); alteração de tarifas e de termos com aviso prévio de 30 dias e direito de rescisão sem multa; prazo indeterminado, rescisão com aviso de 30 dias, rescisão imediata por fraude ou falta grave; efeitos da rescisão (cobrança das vendas já feitas continua, antecipações devidas são pagas, acesso ao painel para consulta por 90 dias); limitação de responsabilidade; comunicação pelo painel e e-mail cadastrado; assinatura eletrônica válida entre as partes (MP 2.200-2/2001, art. 10, §2º, e Lei 14.063/2020); foro |
| `02-anexo-I-condicoes-comerciais.md` | Anexo I — Condições comerciais da unidade | **Modelo com variáveis** que o sistema preenche por unidade no momento do aceite: setup, mensalidade, dias grátis, comissão (bps), segmento, prazo da antecipação, Pix de recebimento (mascarado), produtos/categorias habilitados, venda B2B habilitada ou não. Data de vigência. Cláusula: valores deste anexo prevalecem sobre qualquer material comercial |
| `03-anexo-II-antecipacao.md` | Anexo II — Política de antecipação | Quando nasce (aceite do contrato do cliente e entrada paga ou dispensada); valor (venda menos comissão; tarifas do Asaas não são descontadas da loja); aprovação pelo financeiro; prazo de envio (até 24 h após aprovação, em dia útil) `[confirmar]`; destino (Pix cadastrado e conferido, titularidade do CNPJ/CPF da unidade ou da matriz); conferência de chave e troca de chave (pedido pelo painel, reconfirmação, aviso, 24 h para contestar); contestação de valor (prazo e canal); estorno e compensação (cancelamento antes da entrega, fraude, documento falso, venda não entregue); não há antecipação por parcela paga; agrupamento por dia só adia o envio |
| `04-anexo-III-conferencia-e-fraude.md` | Anexo III — Conferência do cliente e prevenção a fraude | Passo a passo do balcão: documento original com foto, conferência do rosto, CPF, celular do próprio cliente, autorização de análise lida ao cliente, envio dos documentos, aceite com código enviado ao cliente, identidade por selfie quando exigida; vedações (cadastro de terceiro, documento de outra pessoa, parcelamento para quem não é o comprador); venda B2B: conferência dos poderes do representante (contrato social, procuração); guarda de evidências; consequência do descumprimento (estorno da antecipação, suspensão, rescisão) |
| `05-anexo-IV-dados-pessoais.md` | Anexo IV — Acordo de tratamento de dados (LGPD) | Papéis de cada parte por finalidade (análise de crédito e cobrança: CredMaisPay controladora; atendimento e venda: loja controladora; uso da plataforma: CredMaisPay operadora dos dados da loja) `[verificar com advogado]`; bases legais; dados tratados; suboperadores (Asaas, provedores de IA, e-mail, WhatsApp, Cloudflare, hospedagem); transferência internacional; segurança mínima exigida da loja (uma conta por pessoa, verificação em duas etapas para o responsável, não compartilhar senha, não exportar dados sem necessidade); proibição de usar dados dos clientes do crediário para outra finalidade; incidente (aviso em até 48 h); direitos dos titulares (canal e prazos); retenção e devolução/eliminação ao fim do contrato; auditoria |
| `06-anexo-V-uso-da-plataforma-e-api.md` | Anexo V — Termos de uso do painel, da importação e da API | Contas e responsabilidade pelos acessos; perfis da equipe; importação de clientes e produtos (a loja garante base legal e veracidade); chaves de API (sigilo, revogação, limites do plano, suspensão por abuso); webhooks; ambiente de testes; disponibilidade e manutenção programada; mudança de versão da API com aviso de 90 dias |
| `07-anexo-VI-venda-b2b.md` | Anexo VI — Vendas a empresas (segmento pneus) | Compradora pessoa jurídica, representante com poderes conferidos, contrato no CNPJ da compradora, responsabilidade da loja pela conferência dos poderes |
| `08-termo-adesao-unidade.md` | Termo de Adesão de Unidade ou Filial | A unidade adere ao Contrato de Credenciamento já assinado pelo titular/matriz; Anexo I próprio da unidade; vínculo com a matriz e destino da antecipação; responsável da unidade |
| `09-termo-responsabilidade-acesso.md` | Termo de Responsabilidade de Acesso (equipe da loja) | Atualizar o `docs/contratos/07-termo-responsabilidade-acesso.md` ao modelo atual: uso pessoal da conta, sigilo, proibição de exportar ou fotografar dados, verificação em duas etapas, comunicação de perda de acesso, sanções. Aceito no primeiro acesso de cada pessoa |
| `10-texto-tela-aceite.md` | Texto da tela de aceite eletrônico | O texto curto que aparece na tela antes de assinar: resumo do que está sendo aceito (em tópicos simples), valores do Anexo I, links para cada documento, declaração de poderes do representante, caixa "Li e aceito", aviso de que o aceite tem valor de assinatura e que uma cópia em PDF será enviada por e-mail |
| `11-aviso-alteracao.md` | Modelo de aviso de alteração de tarifas ou termos | Texto do e-mail e da faixa no painel, com data de vigência, o que muda, direito de rescisão sem multa e link para aceitar ou recusar |
| `12-termo-encerramento.md` | Termo de encerramento (distrato) | Data de encerramento, vendas e antecipações pendentes, acesso de consulta por 90 dias, devolução/eliminação de dados, quitação recíproca do que não estiver pendente |
| `13-checklist-juridico.md` | Lista para a revisão do advogado | Perguntas objetivas: enquadramento do credor (D16), limite de acréscimo e CET, papéis LGPD, validade da assinatura eletrônica escolhida, regras do CDC aplicáveis ao cliente final, responsabilidade solidária loja/credora, foro, tributação da comissão e da mensalidade (D6) |

### 4.3 Implementação do aceite no sistema

Tarefas novas, com o prefixo `F16`. Atrás da flag `store_terms` em modo piloto.

| ID | Tarefa | Detalhe | Pronto quando |
| --- | --- | --- | --- |
| F16-01 | Tabelas `store_terms_documents` (tipo, versão, título, corpo, hash SHA-256, vigente a partir de, criado por) e `store_terms_acceptances` (unidade, documento e versão, hash aceito, Anexo I renderizado e seu hash, pessoa que aceitou, CPF mascarado, cargo/poderes declarados, IP de `cf-connecting-ip`, user agent, data e hora, nível de verificação da sessão `aal`, id do PDF) | RLS: operador admin grava documentos; a unidade lê os próprios aceites; aceite só pela RPC. Documento publicado é imutável (nova versão = nova linha) | Teste SQL de imutabilidade e isolamento |
| F16-02 | Publicação de documentos pelo operador admin | Tela em Configurações › Contratos da loja: carregar a versão a partir dos arquivos de `docs/contratos/lojas/` (texto revisado), mostrar diferença para a versão anterior, data de vigência, reconfirmação por código (F2-06) e aprovação dupla (F3-03) | Teste de publicação e de bloqueio sem aprovação |
| F16-03 | Anexo I gerado por unidade | Renderizar o Anexo I com os valores reais da unidade no momento do aceite (tarifas, comissão, segmento, Pix mascarado, B2B); guardar o texto renderizado e o hash no aceite | Teste: mudar a tarifa depois não altera o Anexo I aceito |
| F16-04 | Aceite no cadastro da loja | Em `/cadastro-loja` e no primeiro acesso do responsável: tela com o texto de `10-texto-tela-aceite.md`, links para cada documento, declaração de poderes, caixa de aceite e código de confirmação enviado ao celular e e-mail do responsável (padrão de `src/app/actions/customer-contacts.ts`). Sem aceite válido, a unidade não envia solicitações. Substitui o checkbox atual (`src/components/store-registration-form.tsx:308`) | Teste e2e do cadastro com aceite; teste de bloqueio sem aceite |
| F16-05 | Poderes do representante | Upload do contrato social ou procuração (bucket privado, mesmas regras de upload), conferência pelo operador no credenciamento (F14-13, F15-30) | Teste do upload e da conferência |
| F16-06 | Adesão de unidade e filial | Nova unidade ou filial aceita o Termo de Adesão com o próprio Anexo I; a matriz vê os aceites das filiais | Teste com matriz e duas filiais |
| F16-07 | Nova versão e reaceite | Ao publicar nova versão: aviso pelo modelo `11-aviso-alteracao.md` (e-mail, WhatsApp e faixa no painel) com 30 dias de antecedência; a loja aceita ou pede encerramento; depois da vigência, sem aceite, a unidade fica impedida de enviar novas solicitações (as vendas existentes seguem) | Teste de vigência e de bloqueio |
| F16-08 | PDF assinado e cópia | Gerar PDF com o texto aceito, o Anexo I, as evidências (data, IP, hash, nome, CPF mascarado) e o hash do próprio PDF; enviar por e-mail ao responsável; disponível em "Minha loja › Contratos" e na ficha da loja no operador. Reaproveitar a geração de PDF de `src/lib/contracts/pdf.ts` | PDF baixável; hash conferível |
| F16-09 | Termo de responsabilidade de acesso | Aceite obrigatório no primeiro acesso de cada pessoa da equipe e de cada operador, com versão e evidências | Teste de primeiro acesso |
| F16-10 | Encerramento | Fluxo de encerramento pelo operador com o termo `12-termo-encerramento.md`, bloqueio de novas solicitações, consulta por 90 dias, registro de auditoria | Teste |
| F16-11 | Auditoria e exportação | Toda publicação, aceite, recusa e encerramento em `audit_events`; relatório de aceites por versão para o operador, com exportação auditada (F2-05) | Teste |
| F16-12 | Documentação | Atualizar `PRODUCT.md` (regra de aceite e reaceite), `docs/contratos/README.md` (índice novo, modelo antigo arquivado) e o Guia de uso da loja | Revisão do usuário |

### 4.4 Documentos do cliente final que também precisam de ajuste

Já estão no plano; confirme que foram feitos ao terminar esta frente: CET e encargos no contrato do cliente (F12-02, F15-22), multa e juros gravados na venda (F15-09), política de privacidade reescrita (F15-37), simulador com CET (F15-36), textos de cobrança com identificação do credor e sem urgência falsa (F15-17, F15-18).

## 5. Entrega final

Ao terminar (ou ao ficar bloqueado por decisões), entregue:

1. `docs/prompts-entrega/STATUS.md` atualizado, com cada ID do plano e da Frente Contratos em um destes estados: feito (com evidência), já resolvido, bloqueado (com a decisão ou dependência), não iniciado.
2. Resultado de `pnpm.cmd lint`, `pnpm.cmd typecheck`, `pnpm.cmd test`, testes SQL e `pnpm.cmd build` na versão final, com contagens.
3. Lista das decisões `D1` a `D22` ainda sem resposta e o que cada uma bloqueia.
4. Os documentos de `docs/contratos/lojas/` em versão final, conforme `docs/PROMPT-CODEX-CONTRATOS.md`.
5. O que precisa ser feito em produção pelo usuário (migrations, configurações, consultas de remediação), sem executar nada disso.

Nunca declare o produto "100% pronto" com base em testes parciais. Distinga sempre: aprovado, falhou, bloqueado e não testado.
