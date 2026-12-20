# Usabilidade e arquitetura de uso — avaliação de 17/12/2026

Avaliação heurística feita sobre a prévia local (dados fictícios), com captura de 120 telas a 1600 px
(66 do operador, 50 da loja e as telas da equipe de rua) e conferência das barras a 1290, 1440 e 1920 px.

## Arquitetura de navegação

| Painel | Grupos | Módulos | Telas | Telas só em "Mais" |
| --- | --- | --- | --- | --- |
| Operador (administrador) | 6 | 14 | 66 | 31 (47%) |
| Analista | — | — | 48 | — |
| Financeiro | — | — | 47 | — |
| Suporte | — | — | 44 | — |

Abas visíveis + "Mais" por módulo do operador: Minha mesa 1+2, Comercial 3+2, Crédito 2+4, Formalização 2+0,
Cobrança 3+4, Financeiro 4+4, Atendimento 3+3, Risco 3+2, Diretoria 4+2, Configurações 5+0, Funções em espera 1+8.

Pontos fortes:

- Caminho das tarefas principais curto: Minha mesa → Caixa de entrada → item (2 cliques); Originação → Fila de análise → ficha (2 cliques); Carteira → Cobrança de hoje (1 clique).
- Telas abertas ficam como abas (até 8) e a barra de status mostra o caminho, a empresa, o usuário e a data base.
- Padrão de tela estável: barra de ferramentas com título à direita, indicadores, filtros à esquerda e lista ao centro.
- Cor do botão segue a intenção (`padrao-botoes.md`); confirmações e erros aparecem como aviso animado.

Riscos e recomendações (decisão de produto, não aplicadas):

1. Quase metade das telas do operador só aparece em "Mais". Medir uso real por tela e promover as mais usadas a abas visíveis.
2. "Funções em espera" junta 9 telas (avaliações, avisos, indique e ganhe, equipe de rua, demonstração, prospecção, materiais, TV, funil). Definir quais voltam a um setor e quais saem do menu.
3. Algumas telas pertencem a dois setores (por exemplo Fechamento mensal em Financeiro e Diretoria). Manter um único lugar e um atalho no outro.

## Correções aplicadas nesta rodada

- Barra de módulos da loja sobrepunha a busca entre 1281 e 1700 px: ícones dos módulos somem e a busca estreita nessa faixa.
- Equipe de rua: botões principais, chips ativos e abas inferiores passam do preto para o azul do ERP; seletor de aparência legível no cabeçalho azul.
- Números da loja usavam fonte de código; agora usam a fonte da interface com dígitos alinhados.
- "Marcar recentes como lidos" deixou de aparecer como ação destrutiva (vermelho).
- Tesouraria: cartão "Entrou menos saiu" em azul-marinho em vez de preto.
- Foco do teclado visível em todos os botões coloridos.
- Paleta suavizada: bordas, cabeçalhos de caixa, faixa de abas e listras das tabelas com cinzas mais claros.
- Prévia: Identidade no aceite e fichas da equipe de rua deixaram de mostrar erro por falta de dados fictícios.

## Rodada de 18/12

- App do cliente conferido a 390 px (12 telas, sem rolagem lateral) e ficha do cliente na loja a 1600 px.
- Botões `button-primary`/`button-secondary` da loja ficavam com 44 px no desktop por uma regra global de toque; com mouse voltam a 28 px, como o restante do ERP. No celular continuam com 44 px.
- Cartão "Próximo passo" do cliente: faixa do título com texto claro sobre o azul-marinho.
- Tela da solicitação aguardando aceite deixa de recarregar após 30 minutos, e a consulta ao contrato é registrada uma vez a cada 10 minutos por pessoa e venda.

## Não verificado

- Sem teste com usuários reais; a avaliação é heurística.

## Diagnóstico por módulo — 20/12 (computador)

Medição automática a 1600 px em 61 telas da loja e 82 do operador: botões cheios por tela, posição da primeira ação, altura da página, campos, busca, erros e estados vazios. Uso real em produção na data: 6 lojas, 11 usuários de loja, 1 operador, 11 solicitações, 25 fichas online e 1 venda.

### Operador

| Módulo | Situação | Feito nesta rodada | Ainda a fazer |
| --- | --- | --- | --- |
| Minha mesa (Caixa de entrada) | Tela inicial; colunas vazias ocupavam 1/3; ação do cartão era texto miúdo | Colunas vazias somem; cartões lado a lado; ação em azul com seta; "Adiar" e "Lembrar depois" num só menu (tirar da lista ou criar lembrete) | — |
| Crédito (Fila, Análise) | Faixa de decisão saía toda azul | Cores de decisão (verde, âmbar, vermelho); cartões do topo retos | — |
| Formalização | Sem problemas medidos | — | — |
| Cobrança | Muitos botões cheios por linha, mas são a ação da linha (Cobrar) | — | — |
| Financeiro | Navegação aparecia como ação principal | Setas de período e links de tela em contorno | — |
| Atendimento | Sem ação principal em Atendimento e Cancelamentos (listas de consulta) | — | — |
| Controle (Auditoria) | 66 eventos em cartões, 6.678 px | Uma linha por evento; 40 eventos por página | — |
| Ajustes | Telas de configuração longas com ação no fim (Parcelamento, Contrato) | Botão salvar fixo no rodapé das configurações longas | — |

### Loja

| Módulo | Situação | Feito nesta rodada | Ainda a fazer |
| --- | --- | --- | --- |
| Início e Vendas | Hierarquia boa (1–2 ações principais) | Fichas: "Atender ficha" como ação principal e "aguardando há N dias" a partir de 2 dias | — |
| Clientes | Lista densa, busca presente | Cadastros a completar: CPF, telefone e Completar na própria linha; após salvar, o cursor vai ao próximo nome | — |
| Produtos | Estoque sem busca | Estoque já filtra o histórico por produto e motivo (a medição não reconhecia filtros em lista) | — |
| Financeiro | Movimento do dia mostrava erro na demonstração | Dado simulado corrigido | — |
| Configurações | Seis telas com o mesmo título na barra de telas abertas | A aba mostra a seção ("Equipe e acessos") | — |
| Ajuda e Tutorial | Tutorial com 3.726 px e 1.421 palavras | Tutorial já é dividido por seção e tarefa; busca corrigida para uma linha | — |

Comercial e Ajustes conferidos em 20/12 (14 telas): sem desvios além de "Comissões" como navegação. Os alertas de Monitoramento e WhatsApp na demonstração são esperados (rotinas sem execução e número não conectado).
