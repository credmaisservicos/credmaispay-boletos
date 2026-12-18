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
