# Organização por setores — Fase 0

Data: 17/12/2026. Situação: proposta aprovada para planejamento. Os itens marcados **[a confirmar]** usam um valor padrão até a decisão do responsável.

## 1. Objetivo

A plataforma foi construída por funcionalidade: cerca de 70 telas no painel da administração e 55 no painel da loja, com 3 papéis de operador (`admin`, `analyst`, `finance`) e 3 funções auxiliares (`collection`, `support`, `auditor`). O resultado parece um MVP: cada pessoa abre ferramentas soltas em vez de trabalhar numa mesa do seu setor.

A organização passa a seguir o ciclo de vida do crédito usado por financeiras e sistemas de gestão de empréstimos: **originação** (comercial, análise e formalização), **carteira** (parcelas e pagamentos), **cobrança e recuperação**, com financeiro, atendimento e risco como apoio.

## 2. Princípios

1. **Mesa, não menu.** Cada pessoa entra na fila do seu setor, ordenada por prazo. O menu mostra só os setores dela (no máximo 8 áreas, no máximo 4 abas visíveis por área; o resto fica em "Mais").
2. **Caso com dono.** Ficha, chamado, atraso e divergência têm responsável, prazo e histórico, e podem ser transferidos entre setores sem perder o histórico.
3. **Alçada e segregação de funções.** O valor define quem aprova. Quem aprova crédito não libera repasse; repasse, estorno e mudança de política exigem duas pessoas.
4. **Decisão de crédito humana.** A IA e as regras só sugerem. A aprovação automática de casos fáceis continua desligada por padrão e só o administrador liga (regra do projeto).
5. **Política versionada.** Política de crédito e régua de cobrança são configurações com versão, vigência e auditoria.
6. **O sistema faz o repetitivo.** Lembretes, conciliação e avisos são automáticos; as pessoas tratam as exceções.
7. **Esconder não é apagar.** Funções sem operação saem do dia a dia e ficam em Ajustes › Funções em espera, só para o administrador. Rotas e dados continuam.

## 3. Setores

| # | Setor | Missão | Mesa (tela inicial) | Indicadores |
|---|---|---|---|---|
| 1 | Comercial | Trazer e ativar lojas | Lojas sem venda há 7 dias, cadastros novos, saúde da rede | Lojas ativas, vendas por loja, ticket médio, fichas por loja |
| 2 | Crédito (mesa de crédito) | Decidir com qualidade e no prazo | Fila por SLA de 2 h, com alçada por valor | Tempo até a decisão, taxa de aprovação, inadimplência na 1ª parcela (FPD) por analista e por loja |
| 3 | Formalização | Transformar aprovação em contrato assinado e entrada paga | Aprovadas sem aceite, identidade pendente, entrada vencida, link expirado | Tempo da aprovação à assinatura, desistência após aprovação |
| 4 | Cobrança | Receber por faixa de atraso | Fila do dia: promessas vencidas, depois faixa D+1 a D+30, depois acordos | Roll rate entre faixas, % recuperado por faixa, promessas cumpridas |
| 5 | Financeiro | Dinheiro certo no lugar certo | Divergências, repasses a aprovar, fechamento | Divergências abertas, repasses no prazo, diferença de fechamento |
| 6 | Atendimento | Resolver cliente e loja | Chamados por prazo | Tempo da 1ª resposta, tempo de solução, reabertura |
| 7 | Risco e compliance | Proteger a carteira e cumprir a LGPD | Alertas de safra, fraude e identidade, pedidos LGPD, auditoria | Inadimplência por safra, FPD por loja, alertas abertos, prazos LGPD |
| 8 | Diretoria | Decidir | Painel com os indicadores dos 7 setores, cada número abre a mesa responsável | — |

A **Administração** do sistema (configurações, integrações, equipe e permissões) fica em Ajustes e não é um setor de operação.

**Ouvidoria [a confirmar]:** a CredCompras não é instituição autorizada pelo Banco Central hoje. Como boa prática, a reclamação sobre um atendimento concluído vai para uma fila de 2ª instância fora do Atendimento (no setor Risco e compliance até existir uma pessoa dedicada). Se a empresa virar instituição autorizada, a ouvidoria precisa ficar independente de risco, compliance e auditoria (Resolução BCB 28/2020).

## 4. Jornada de uma compra

1. **Loja (vendedor):** simula, preenche a ficha e anexa documentos. A ficha entra no Crédito com SLA de 2 h.
2. **Crédito:** a analista abre a próxima da fila. Dentro da alçada, decide; acima, a ficha sobe ao supervisor. Pendência pausa o SLA e avisa a loja.
3. **Formalização:** o cliente recebe o link e faz identidade, aceite e entrada. Lembretes automáticos em 1 h, 1 dia e 3 dias. A mesa mostra só os casos travados.
4. **Financeiro:** o Asaas confirma o pagamento, o sistema concilia, a antecipação entra no repasse do dia (uma pessoa prepara, outra aprova).
5. **Cobrança:** régua por faixa (seção 6).
6. **Atendimento:** pedidos do cliente e da loja viram chamados; assunto de cobrança é transferido para a Cobrança com o histórico.
7. **Risco:** acompanha a carteira por safra e por loja e abre alertas para o Comercial e para o Crédito.

## 5. Alçadas de crédito [a confirmar]

| Nível | Valor financiado (sem entrada) | Observação |
|---|---|---|
| Analista | até R$ 3.000 | Decide sozinho |
| Supervisor de crédito | de R$ 3.000,01 a R$ 8.000 | A ficha sobe automaticamente |
| Gestor de crédito | acima de R$ 8.000, ou exposição total do CPF acima do limite definido | Segunda revisão obrigatória (já existe `application_second_reviews`) |

A alçada usa a exposição total do CPF (compras abertas + nova compra), não só a compra atual. Recusa nunca é automática.

## 6. Régua de cobrança [a confirmar]

| Faixa | Responsável | Ação |
|---|---|---|
| D−5 a D0 | Sistema | Lembrete com boleto e Pix por WhatsApp e e-mail (já existe) |
| D+1 a D+30 | Cobrador | Fila de contato; registro de promessa com data; promessa vencida volta para a fila |
| D+31 a D+90 | Supervisor de cobrança | Proposta de acordo pelo link do cliente (renegociação já existe) |
| acima de D+90 | Recuperação | Negativação e/ou empresa terceirizada, com registro e aviso prévio ao cliente |

Padrão adotado: a cobrança é feita pela CredCompras até D+90; a loja só acompanha (painel "Clientes em atraso"). **[a confirmar]** quem assume após D+90.

## 7. Papéis

Modelo: **setor + nível**. Uma pessoa pode ter mais de um setor (equipe pequena acumula funções).

- Setores: `comercial`, `credito`, `formalizacao`, `cobranca`, `financeiro`, `atendimento`, `risco`, `diretoria`, `administracao`.
- Níveis: `operador`, `supervisor`, `gestor`.

Conversão dos papéis atuais (sem perder acesso no dia da troca):

| Hoje | Passa a ter |
|---|---|
| `admin` | todos os setores, nível gestor, mais `administracao` |
| `analyst` | `credito` e `formalizacao`, nível operador |
| `finance` | `financeiro` e `cobranca`, nível operador |
| função `collection` | `cobranca`, nível operador |
| função `support` | `atendimento`, nível operador |
| função `auditor` | `risco`, nível operador, somente leitura |

Segregação obrigatória:

- Quem aprova uma ficha não aprova o repasse da mesma venda.
- Repasse, estorno e baixa manual: preparar e aprovar são pessoas diferentes.
- Mudança de política de crédito ou de régua: proposta por um, publicada por outro, com versão.
- `risco` lê tudo e não altera operações.

**[a confirmar] Equipe atual:** quantas pessoas e em quais setores. Até a resposta, a conversão acima vale para todos.

## 8. Mapa das telas — painel da administração

Legenda: **Aba** = na faixa principal do setor; **Mais** = no menu "Mais" do setor; **Escondida** = em Ajustes › Funções em espera (só administrador); **Juntar** = vira filtro ou parte de outra tela numa fase posterior. Uso = registros em produção em 17/12/2026.

| Rota | Setor | Posição | Uso / observação |
|---|---|---|---|
| `/operador/caixa` | Mesa pessoal (todos) | Aba | Caixa de entrada vira "Minha mesa" |
| `/operador/pendencias` | Mesa pessoal | Mais | 0 tarefas |
| `/operador/tarefas` | Mesa pessoal | Mais | 0 lembretes |
| `/operador/fila` | Crédito | Aba | Mesa do setor |
| `/operador/fichas` | Crédito | Aba | 25 pré-fichas |
| `/operador/analise` | Crédito | Contextual | Botão "Analisar a próxima" |
| `/operador/solicitacoes` | Crédito | Mais | Juntar como filtro da fila |
| `/operador/consultas` | Crédito | Mais | 5 consultas |
| `/operador/pre-aprovados` | Crédito | Mais | 30 ofertas |
| `/operador/restricoes` | Crédito | Mais | 0 |
| `/operador/contratos` | Formalização | Aba | Base da mesa de Formalização |
| `/operador/identidade` | Formalização | Aba | Conferência de identidade |
| `/operador/cobranca-hoje` | Cobrança | Aba | Mesa do setor |
| `/operador/vencidas` | Cobrança | Aba | Atraso e acordos |
| `/operador/renegociacoes` | Cobrança | Mais | Juntar em Atraso e acordos |
| `/operador/cobrancas` | Cobrança | Aba | Parcelas e boletos |
| `/operador/entregas` | Cobrança | Mais | Envios de mensagens |
| `/operador/cobrancas/lote` | Cobrança | Mais | |
| `/operador/cobrancas/lembretes` | Cobrança | Mais | |
| `/operador/contatos-invalidos` | Cobrança | Mais | Saiu de Clientes: afeta o contato da cobrança |
| `/operador/conciliacao` | Financeiro | Aba | Mesa do setor |
| `/operador/financeiro` | Financeiro | Aba | Visão geral |
| `/operador/repasses` | Financeiro | Aba | Antecipações |
| `/operador/fechamento` | Financeiro | Aba | |
| `/operador/movimentacoes` | Financeiro | Mais | |
| `/operador/mensalidades` | Financeiro | Mais | 2 cobranças de mensalidade |
| `/operador/custos` | Financeiro | Mais | 2 despesas |
| `/operador/tesouraria` | Financeiro | Mais | |
| `/operador/atendimentos` | Atendimento | Aba | Mesa do setor (cliente) |
| `/operador/suporte` | Atendimento | Aba | 4 chamados de lojas |
| `/operador/respostas` | Atendimento | Mais | 0 respostas prontas |
| `/operador/cancelamentos` | Atendimento | Mais | 0 pedidos |
| `/operador/pos-venda` | Atendimento | Mais | 0 eventos |
| `/operador/lojas` | Comercial | Aba | 7 lojas |
| `/operador/lojas/cadastros` | Comercial | Aba | 5 cadastros |
| `/operador/saude-lojas` | Comercial | Aba | Base da mesa do Comercial |
| `/operador/materiais` | Comercial | Mais | 57 materiais |
| `/operador/vendas` | Comercial | Mais | Consulta de vendas da rede |
| `/operador/comunicados` | Comercial | Escondida | 0 comunicados |
| `/operador/demonstracao` | Comercial | Escondida | |
| `/operador/rua` | Comercial | Escondida | 0 agentes |
| `/operador/prospeccao` | Comercial | Escondida | 0 prospectos |
| `/operador/funil-comercial` | Comercial | Escondida | |
| `/operador/indicacoes` | Comercial | Escondida | 0 indicações |
| `/operador/clientes` | Busca global e ficha do cliente | Aba em Atendimento | Ficha completa do CPF usada por todos |
| `/operador/cadastros-parecidos` | Risco e compliance | Mais | Fraude e duplicidade |
| `/operador/safra` | Risco e compliance | Aba | Base da mesa de Risco |
| `/operador/auditoria` | Risco e compliance | Aba | 834 eventos |
| `/operador/seguranca` | Risco e compliance | Mais | |
| `/operador/lgpd` | Risco e compliance | Aba | 0 pedidos; obrigação legal |
| `/operador/avaliacoes` | Atendimento | Escondida | 0 avaliações |
| `/operador/avisos-clientes` | Atendimento | Escondida | 0 avisos |
| `/operador/painel` | Diretoria | Aba | Base do painel único |
| `/operador/indicadores` | Diretoria | Aba | |
| `/operador/relatorios` | Diretoria | Aba | Resultados financeiros |
| `/operador/relatorios/atendimentos` | Diretoria | Mais | |
| `/operador/relatorios/montar` | Diretoria | Mais | 0 modelos salvos |
| `/operador/tv` | Diretoria | Escondida | |
| `/operador/configuracoes` (e subpáginas) | Administração | Ajustes | |
| `/operador/mensagens`, `/operador/whatsapp` | Administração | Ajustes | 0 modelos de mensagem |
| `/operador/equipe` | Administração | Ajustes | Passa a definir setor e nível |
| `/operador/saude` | Administração | Ajustes | Monitoramento do sistema |
| `/operador/ajuda` | Todos | Ajustes | |
| `/operador/funcoes` | Substituída | — | As funções viram setores (seção 7) |

## 9. Mapa das telas — painel da loja

Perfis: **vendedor** (balcão), **caixa** (recebimentos e movimento do dia), **gerente** (tudo da loja). As permissões finas atuais (`propostas_criar`, `caixa_ler`, `repasses_ler` etc.) continuam por baixo; os perfis definem a mesa e o menu.

| Área | Telas | Perfis |
|---|---|---|
| Balcão | Início, Solicitações, Fichas online, Simular parcelas, Buscar cliente pelo CPF, Pré-aprovados, Consulta de crédito | vendedor, gerente |
| Clientes | Clientes, A completar (1.438), Empresas PJ (472), Importar, Recompra | vendedor, gerente |
| Produtos | Catálogo (910), Estoque (257 movimentos), Importar, Etiquetas | gerente |
| Financeiro | Visão geral, Antecipações, Movimento do dia, Vendas pagas, Clientes em atraso, Saúde da carteira, Mensalidade | caixa, gerente |
| Gestão | Dados da loja, Equipe e acessos, Conta de recebimento, Contratos, Integrações, Notificações, Atividades, Unidades | gerente |
| Ajuda | Ajuda, Tutorial, Treinamento, Suporte, Novidades | todos |
| Escondidas (uso zero) | Orçamentos, Agenda, Pós-venda, Mural, Funil comercial, Tela do balcão (TV), Comunicados | religáveis por loja |
| Materiais e divulgação | Link e cartaz, Materiais | gerente |

## 10. O que é novo (não existe hoje)

| Item | Fase | Banco |
|---|---|---|
| Menu por setor e mesa de cada setor | 1 | Não |
| Mesa de Formalização (casos travados) e mesa do Comercial | 1 | Não |
| Setor + nível por pessoa, alçada por valor, segregação | 2 | Sim |
| Caso com dono, prazo e transferência entre setores | 3 | Sim |
| Promessa de pagamento com data na Cobrança | 3 | Sim |
| Indicadores padrão (FPD, roll rate, SLA) nas mesas e no painel da Diretoria | 3 | Sim (consultas) |
| Política de crédito e régua versionadas | 4 | Sim |
| Fila de 2ª instância (ouvidoria) | 4 | Sim |
| Perfis vendedor, caixa e gerente na loja | 5 | Sim |
| Juntar telas repetidas (seção 8, coluna "Juntar") | 6 | Não |

## 11. Fases

| Fase | Entrega | Critério de conclusão |
|---|---|---|
| 0 | Este documento | Itens [a confirmar] respondidos |
| 1 | Menu por setor, menu "Mais", funções sem uso escondidas, mesas de Formalização e Comercial | Cada setor com no máximo 4 abas visíveis; comparação visual sem regressão. **Concluída em 17/12/2026** (grupos Mesa, Originação, Carteira, Relacionamento, Controle e Ajustes) |
| 2 | Setor + nível, alçadas e segregação | Testes SQL de acesso por setor; papéis atuais convertidos sem perda |
| 3 | Casos, transferência, promessas, indicadores | Toda fila mostra dono e prazo |
| 4 | Política versionada e 2ª instância | Mudança de política exige duas pessoas e fica auditada |
| 5 | Perfis da loja | Vendedor, caixa e gerente abrem a própria mesa |
| 6 | Limpeza | Telas da coluna "Juntar" incorporadas e removidas do menu |

## 12. Decisões pendentes

1. Equipe atual: pessoas e setores de cada uma.
2. Valores das alçadas (seção 5).
3. Quem cobra após D+90 e se haverá empresa terceirizada (seção 6).
4. Intenção de se tornar instituição autorizada pelo Banco Central (define a ouvidoria).

## Referências

- Módulos de sistemas de gestão de empréstimos: originação, carteira, cobrança e conformidade — https://www.dhiwise.com/post/loan-management-system-modules-that-improve-workflow
- Esteira de crédito em operações estruturadas (cadastro a recuperação) — https://antecipafacil.com.br/artigo/estruturacao-de-fidc-explicado-para-analista-de-backoffice
- Régua de cobrança por marcos e faixas de atraso — https://www.infinitepay.io/blog/pague-seus-boletos-com-facilidade e https://cursa.app/pt/pagina/politicas-simples-de-cobranca-para-reduzir-inadimplencia-e-pmr
- Ouvidoria independente (Resolução BCB/DC 28/2020) — https://www.legisweb.com.br/legislacao/?id=403173
