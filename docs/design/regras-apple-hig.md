# Regras de design derivadas do Apple HIG

Fonte: Apple Human Interface Guidelines (páginas de iOS/iPadOS e orientações gerais), lidas em 2026-11-11. As regras valem primeiro para os painéis usados no celular (loja e cliente no iPhone) e, quando fizer sentido, para o painel do operador no desktop.
Equivalências para a web: 1 pt do HIG equivale a cerca de 1 px de CSS no iPhone; Dynamic Type corresponde a respeitar o aumento de texto do navegador e do sistema; SF Symbols corresponde a usar ícones consistentes de uma só família.

## Princípios gerais de hierarquia e consistência

- Ordene o conteúdo por importância: o mais importante fica no topo e no lado inicial (esquerdo) da tela, porque as pessoas leem de cima para baixo.
- Alinhe os elementos para facilitar a leitura e use recuo apenas para indicar subordinação; itens alinhados parecem relacionados.
- Agrupe itens relacionados com espaço vazio, contêineres ou separadores.
- Use divulgação progressiva: mostre primeiro o essencial e esconda o restante em menus, telas internas ou seções expansíveis.
- Diferencie controles de conteúdo: barras e botões flutuantes precisam parecer uma camada funcional acima do conteúdo.
- Prefira interações familiares e consistentes a gestos ou padrões inventados que a pessoa precise aprender.

## Layout e áreas seguras

- Respeite as áreas seguras do aparelho (entalhe, Dynamic Island, indicador de início): use `env(safe-area-inset-*)` para que nada importante fique coberto.
- Decida o layout pelo espaço disponível (largura da janela), não pelo tipo de aparelho ou pela orientação.
- Mantenha a mesma funcionalidade em qualquer largura; pode mudar apenas quanto dela fica visível (por exemplo, abas no celular e barra lateral no desktop).
- Prepare o layout para texto maior: elementos lado a lado devem poder empilhar e linhas de lista devem crescer em altura sem cortar ou sobrepor texto.
- Teste os extremos primeiro: a menor e a maior largura, e o menor e o maior tamanho de texto.
- Ao trocar de largura, mantenha o layout reconhecível; a pessoa não deve sentir que entrou em outro aplicativo.
- Fundos de tela cheia devem se estender por baixo das barras de abas e de ferramentas.

## Tipografia

- Use 17 pt como tamanho padrão de texto no iPhone e nunca menos de 11 pt.
- Evite pesos finos (Ultralight, Thin, Light); prefira Regular, Medium, Semibold ou Bold, principalmente em texto pequeno. Se usar fonte fina, aumente o tamanho.
- Crie hierarquia com peso, tamanho e cor, e mantenha essa hierarquia quando o texto for ampliado.
- Use o mínimo possível de famílias tipográficas.
- Defina uma escala fixa de estilos de texto (título grande, título, título de seção, corpo, legenda) e reutilize-a em todas as telas.
- Ao ampliar o texto, priorize o conteúdo importante; rótulos de abas, por exemplo, não precisam crescer como o corpo do texto.
- Evite truncar texto quando o tamanho aumenta; permita quebra em várias linhas e, em áreas estreitas, empilhe o texto acima dos itens secundários.
- Reduza o número de colunas quando o texto estiver grande.
- Com três linhas de texto ou mais, não use entrelinha apertada.
- Ícones que comunicam informação importante devem crescer junto com o texto.

## Cor e contraste

- Não use a mesma cor para significados diferentes; se a cor da marca indica "clicável", não a use em texto que não é clicável.
- Nunca dependa só da cor para indicar estado, interatividade ou informação essencial; acrescente texto, ícone ou forma.
- Garanta contraste mínimo de 4.5:1 para texto até 17 pt, e de 3:1 para texto de 18 pt ou mais ou em negrito. Para cores próprias, busque 7:1, especialmente em texto pequeno.
- Defina cores por função (fundo primário, secundário e terciário; rótulo primário, secundário e terciário; separador; link) e não troque essas funções, por exemplo usando a cor de separador em texto.
- Use cor com moderação em barras e controles; reserve-a para ações principais e indicadores de estado, aplicando-a ao fundo do botão principal, não a vários controles ao mesmo tempo.
- Se o conteúdo for colorido, mantenha barras e rótulos de controles monocromáticos ou com cor de destaque bem diferente.
- Considere o significado cultural das cores (vermelho e verde nem sempre significam o mesmo) e ofereça uma variante de contraste aumentado (`prefers-contrast: more`).
- Teste as cores sob luz forte e em ambiente escuro.

## Modo escuro

- Siga a preferência do sistema (`prefers-color-scheme`); não crie um seletor de tema próprio do app.
- Garanta que todas as telas fiquem legíveis nos dois modos, inclusive com contraste aumentado e transparência reduzida.
- Cores do modo escuro não são simples inversões: defina fundos mais escuros e primeiros planos mais claros para cada cor.
- Mantenha o contraste mínimo de 4.5:1 também no modo escuro.
- Use fundos "elevados" um pouco mais claros para painéis e modais sobre a tela base, para indicar profundidade.
- Escureça levemente imagens com fundo branco para que não brilhem no modo escuro.
- Verifique ícones e ilustrações nos dois modos; crie versões separadas quando um só arquivo não funcionar.
- Faça a tela de abertura acompanhar o modo de aparência atual.

## Ícones

- Use desenhos simples e reconhecíveis, com metáforas familiares ligadas à ação ou ao conteúdo.
- Mantenha todos os ícones da mesma família: mesmo tamanho visual, nível de detalhe, espessura de traço e perspectiva.
- Combine o peso do ícone com o peso do texto ao lado.
- Ajuste o centro óptico de ícones assimétricos em vez de centralizá-los só pela geometria.
- Associe ações comuns a ícones conhecidos (compartilhar, lixeira para excluir, lupa para buscar, mais para adicionar, reticências para "Mais", funil de linhas para filtrar).
- Evite texto dentro de ícones, salvo quando for essencial; nesse caso, localize-o.
- Dê a cada ícone sem rótulo um texto alternativo (`aria-label`) para leitores de tela.
- Use figuras humanas neutras em gênero.

## Botões

- Garanta área de toque de pelo menos 44x44 pt em cada botão; o mínimo absoluto é 28x28 pt.
- Deixe espaço entre controles: cerca de 12 pt ao redor de elementos com borda ou fundo e cerca de 24 pt ao redor de elementos sem borda.
- Todo botão personalizado precisa de estado pressionado visível.
- Use no máximo um ou dois botões de estilo proeminente por tela, para a ação mais provável.
- Diferencie a opção preferida pelo estilo, não pelo tamanho; botões de um mesmo conjunto têm o mesmo tamanho.
- Comece o rótulo com um verbo e use poucas palavras ("Gerar boleto", não "Vamos lá!").
- Nunca dê o papel de ação principal a uma ação destrutiva; ações destrutivas usam vermelho.
- Em ações que não terminam na hora, mostre um indicador de atividade dentro do botão e, se ajudar, troque o rótulo (por exemplo, "Enviando…").

## Barra de abas

- Use a barra de abas só para navegar entre seções principais; ações sobre a tela atual vão para uma barra de ferramentas.
- Mantenha a barra visível em todas as seções; ela só pode ficar coberta por uma tela modal.
- Use poucas abas e evite a aba "Mais" de transbordo; para estruturas complexas no desktop, prefira barra lateral.
- Não desative nem esconda abas quando o conteúdo estiver indisponível; mostre a seção vazia e explique por quê.
- Dê rótulo a cada aba, de preferência com uma só palavra, e use ícones preenchidos da mesma família.
- Use selo (badge) vermelho apenas para informação crítica, para não diluir seu significado.
- Não use na barra uma cor parecida com a do fundo do conteúdo.

## Barras de ferramentas e busca

- Coloque poucos itens na barra; só o essencial no celular, e o restante num menu "Mais".
- Dê a cada tela um título curto, com menos de 15 caracteres, que não seja o nome do app.
- Use os botões padrão de Voltar e Fechar com o ícone padrão, sem escrever "Voltar" ou "Fechar".
- Tenha só uma ação principal destacada (como "Concluir" ou "Enviar"), no lado final (direito) da barra.
- Agrupe itens por função e frequência, com no máximo três grupos; separe botões com texto para que não pareçam um só.
- Prefira ícones simples sem borda; use texto apenas quando a ação não tiver ícone claro (como "Editar").
- No campo de busca, use um texto de exemplo que indique o que pode ser buscado e comece a buscar enquanto a pessoa digita.
- Mostre os resultados mais relevantes primeiro e ofereça filtros simples; comece com o escopo mais amplo.
- No celular, coloque a busca embaixo quando houver espaço; uma busca que filtra uma única lista fica logo acima dessa lista.

## Menus e controles segmentados

- Escreva rótulos de menu claros e curtos, começando por verbo nas ações.
- Liste primeiro os itens mais importantes ou mais usados e separe grupos relacionados com divisória.
- Mostre itens indisponíveis esmaecidos, sem escondê-los; o menu em si deve continuar acessível.
- Use ícones nos itens com moderação e, em um mesmo grupo, coloque ícone em todos ou em nenhum.
- Evite submenus; se usar, limite a um nível e, acima de cerca de cinco itens, crie outro menu.
- Mostre com marca de seleção (checkmark) os atributos ativos.
- Use controle segmentado para opções muito relacionadas que afetam a mesma visão (por exemplo, período de um gráfico); para seções separadas do app, use abas.
- Limite o controle segmentado a cerca de cinco segmentos no iPhone, com larguras iguais.
- Use só texto ou só ícone num mesmo controle segmentado, com substantivos como rótulo, e não misture seleção com ações.

## Listas e tabelas

- Prefira listas para exibir texto; o formato em linhas facilita a leitura rápida.
- Mantenha o texto de cada linha curto; para conteúdo longo, mostre só o título e abra o detalhe em outra tela.
- Quando o texto puder ser cortado, considere reticências no meio para preservar início e fim (útil em códigos e números longos).
- Dê retorno visual ao tocar numa linha: destaque a linha que leva a outra tela, ou marque com checkmark a opção escolhida.
- Use o indicador de avanço (chevron) para abrir o próximo nível, e o botão de informação só para mostrar detalhes do item.
- Use títulos de coluna descritivos (substantivos, sem pontuação final) em tabelas com várias colunas.
- Use estilo agrupado, com cabeçalhos e espaço entre grupos, para separar conjuntos de dados.
- No desktop, permita ordenar por coluna quando isso agregar valor.

## Campos de texto

- Mantenha sempre um rótulo visível além do texto de exemplo (placeholder), porque ele some ao digitar.
- Use campo seguro para senhas e dados sensíveis.
- Ajuste a largura do campo à quantidade de texto esperada, empilhe campos verticalmente e use larguras consistentes.
- Mostre o teclado adequado ao conteúdo (`inputmode` e `type` para números, e-mail, telefone).
- Formate valores numéricos e moeda conforme a localidade, sem supor um formato fixo.
- Valide no momento certo: e-mail ao sair do campo; nome de usuário ou senha antes de sair do campo.
- Mostre o erro ao lado do campo, explicando como corrigir.
- Ofereça botão de limpar no fim do campo quando fizer sentido, e mantenha a ordem de foco lógica entre campos.

## Painéis (sheets) e modalidade

- Use painel para uma tarefa curta e ligada ao contexto atual; para fluxos longos ou complexos, use tela cheia.
- Mostre só um painel por vez; feche o primeiro antes de abrir outro.
- Sempre acompanhe o botão "Concluir" de um "Cancelar" (ou "Voltar" em fluxos com etapas), e nunca mostre os três juntos.
- No celular, "Cancelar" fica no lado inicial (esquerdo) do topo e "Concluir" no lado final (direito), inativo enquanto a tarefa não estiver completa.
- Em painéis redimensionáveis, mostre a alça (grabber) no topo e considere a altura média (cerca de metade da altura total) para conteúdo progressivo.
- Permita fechar o painel deslizando para baixo; se houver alterações não salvas, peça confirmação com action sheet.
- Use modal não bloqueante apenas quando o painel precisar agir sobre a tela de trás.

## Alertas e action sheets

- Use alertas com moderação, só para informação crítica e, de preferência, que exija ação.
- Não use alerta apenas para informar, nem ao abrir o app; mostre o problema de forma discreta no contexto.
- Não alerte em ações comuns que podem ser desfeitas; alerte em ações destrutivas incomuns e irreversíveis.
- Escreva um título que descreva a situação em até duas linhas; evite títulos vazios como "Erro" ou "Erro 329347".
- Use no máximo três botões, com títulos de uma ou duas palavras que descrevem o resultado; evite "OK" fora de alertas informativos e evite "Sim" e "Não".
- Sempre chame de "Cancelar" o botão que cancela, e nunca o torne o botão padrão; o botão padrão fica à direita numa linha ou no topo numa pilha.
- Use estilo destrutivo para destacar uma ação destrutiva que a pessoa não escolheu deliberadamente.
- Use action sheet, não alerta nem menu, para oferecer escolhas ligadas a uma ação iniciada pela pessoa; título em uma linha, ações destrutivas no topo, "Cancelar" embaixo, sem rolagem.

## Feedback

- Ajuste a forma do aviso à importância: estado passivo no próprio contexto; risco de perda de dados interrompe a pessoa.
- Ofereça o feedback por mais de um meio (cor, texto e, quando houver, vibração) para que funcione com som desligado e com leitor de tela.
- Integre o estado perto dos itens que ele descreve (por exemplo, "Atualizado agora" no topo da lista).
- Avise antes de uma ação que cause perda de dados inesperada e irreversível; não avise quando a perda é o resultado esperado.
- Confirme a conclusão apenas de ações realmente importantes, como um pagamento.
- Quando um comando não puder ser executado, diga por quê e o que fazer.

## Carregamento e progresso

- Mostre algo o mais rápido possível, com marcadores de conteúdo (skeleton) que são substituídos pelos dados.
- Permita que a pessoa use outras partes do app enquanto algo carrega.
- Prefira indicador determinado (com porcentagem ou etapas) quando a duração for conhecida, e troque de indeterminado para determinado assim que possível.
- Seja preciso no avanço; não mostre 90% em cinco segundos e os últimos 10% em cinco minutos.
- Mantenha o indicador em movimento; se o processo travar, explique o problema e o que fazer.
- Não troque um indicador circular por uma barra no meio do processo, e mantenha o indicador sempre no mesmo lugar.
- Evite descrições vagas como "Carregando"; se usar texto, diga o que está acontecendo.
- Ofereça "Cancelar" quando interromper não tiver efeito colateral, e avise se cancelar fizer perder o progresso.
- Atualize os dados automaticamente; puxar para atualizar é complemento, não a única forma.

## Primeira abertura e onboarding

- Abra o app imediatamente; a tela de abertura deve ser quase idêntica à primeira tela, sem texto, logotipo ou propaganda.
- Restaure o estado anterior ao reabrir (tela, filtros, posição de rolagem).
- Torne o onboarding rápido e opcional; se a pessoa pular o tutorial, não o mostre de novo, mas deixe-o acessível em ajuda ou configurações.
- Prefira dicas no contexto, perto da área da interface que explicam, a um fluxo único longo.
- Ensine pela interação, deixando a pessoa experimentar a ação com segurança.
- Adie configurações não essenciais e ofereça padrões razoáveis.
- Peça permissões no momento em que a função for usada, não na abertura.

## Movimento

- Use animação com propósito, nunca como enfeite.
- Nunca use movimento como único meio de comunicar algo importante.
- Faça o movimento seguir o gesto: o que desce do topo não deve sair pela lateral.
- Mantenha animações de feedback breves e precisas, principalmente em ações frequentes.
- Não obrigue a pessoa a esperar uma animação terminar para continuar.
- Respeite "Reduzir movimento" (`prefers-reduced-motion`): reduza zoom, escala e movimentos repetitivos, troque deslocamentos por esmaecimento e evite animar desfoque.
- Evite animações rápidas ou piscantes.

## Gráficos

- Escolha a marca pelo objetivo: barras para comparar categorias ou somas por período; linhas para tendência ao longo do tempo; pontos para valores individuais.
- Em gráficos de barras, comece o eixo vertical em zero.
- Use sequências familiares nos eixos (0, 5, 10) e uma quantidade de linhas de grade que ajude sem poluir.
- Dê título e resumo que digam a mensagem principal antes dos detalhes.
- Mantenha os dados como elemento mais proeminente; eixos e descrições ficam em segundo plano.
- No celular, maximize a largura da área do gráfico e encurte os rótulos do eixo vertical; unidades podem ir no título.
- Não dependa só de cor para distinguir séries; use formas, padrões ou separadores entre áreas contíguas.
- Não exija interação para revelar informação crítica; se houver toque, amplie a área de toque para toda a região do gráfico.
- Dê rótulos acessíveis com valores reais e contexto, sem termos subjetivos e sem formatos ambíguos ("6 de junho", não "6/6").
- Alinhe a borda inicial do gráfico com a dos demais elementos da tela.

## Texto da interface (writing)

- Defina uma voz que transmita confiança e estabilidade, e mantenha uma lista de termos para usar sempre as mesmas palavras.
- Ajuste o tom ao contexto: direto e sério em erros de pagamento, leve em conquistas.
- Seja claro e breve; corte palavras desnecessárias.
- Use linguagem simples, sem jargão e sem termos com gênero; defina termos técnicos quando forem inevitáveis.
- Rotule botões e links com verbos; evite "Clique aqui" e, no celular, diga "toque", não "clique".
- Escolha uma regra de maiúsculas para cada tipo de elemento e aplique-a sempre.
- Use rótulos consistentes em fluxos de várias etapas ("Começar", "Continuar", "Concluir").
- Evite "nós" em mensagens de erro: "Não foi possível carregar o conteúdo" é melhor que "Estamos com problemas".
- Escreva erros perto do problema, sem culpar a pessoa, dizendo como corrigir e sem interjeições como "ops!".
- Em telas vazias, explique a situação e ofereça o próximo passo com um botão ou link.

## Acessibilidade e inclusão

- Permita ampliar o texto até pelo menos 200% sem perda de conteúdo ou função.
- Garanta contraste mínimo (4.5:1 até 17 pt; 3:1 a partir de 18 pt ou em negrito) nos modos claro e escuro.
- Descreva a interface para leitores de tela: todo controle e imagem informativa tem nome acessível.
- Ofereça alternativa por toque para todo gesto (por exemplo, botão de excluir além de deslizar) e use gestos simples.
- Permita navegar e operar tudo só pelo teclado, sem sobrescrever atalhos do sistema.
- Minimize elementos que somem sozinhos por tempo; prefira fechar por ação explícita.
- Peça confirmação dupla em ações difíceis de desfazer quando a pessoa precisa de mais apoio.
- Trate a pessoa por "você", evite humor, expressões regionais e estereótipos, e use imagens que representem diversidade.
- Prepare datas, horários e valores para formatação por localidade.

## Privacidade

- Peça apenas os dados de que a função realmente precisa, e só quando a pessoa usa essa função.
- Seja transparente sobre como os dados são coletados e usados.
- Ao pedir permissão (câmera, localização), escreva uma frase curta, ativa e específica que explique o uso.
- Uma tela de explicação antes do pedido do sistema tem um único botão ("Continuar"), sem "Permitir", sem cancelar e sem incentivos.
- Não dependa só de senha: ofereça verificação em duas etapas, chaves de acesso (passkeys) ou biometria quando possível.
- Nunca guarde senhas ou dados sensíveis em texto puro e não invente esquemas próprios de autenticação.

## Checklist de revisão de tela

Responda sim ou não. Todo "não" precisa de correção ou justificativa.

1. O conteúdo mais importante está no topo e à esquerda?
2. Nada importante fica sob o entalhe, a Dynamic Island ou o indicador de início?
3. O texto de corpo tem cerca de 17 pt e nenhum texto tem menos de 11 pt?
4. Não há pesos finos (Thin, Light) em texto pequeno?
5. Com o texto ampliado a 200%, nada é cortado, sobreposto ou perde função?
6. O contraste é de pelo menos 4.5:1 em texto normal e 3:1 em texto grande ou negrito, nos modos claro e escuro?
7. Nenhuma informação ou estado depende só de cor?
8. A tela segue o modo claro ou escuro do sistema e fica legível nos dois?
9. Todo alvo de toque tem pelo menos 44x44 pt e há espaço suficiente entre controles?
10. Há no máximo um ou dois botões proeminentes, e nenhum deles é destrutivo?
11. Todo botão tem estado pressionado e mostra indicador de atividade quando demora?
12. Os rótulos de botões começam com verbo e são curtos?
13. A barra de abas está visível, com abas rotuladas, nenhuma desativada ou escondida, e sem ações misturadas à navegação?
14. O título da tela tem menos de 15 caracteres e há no máximo uma ação principal na barra?
15. Os ícones são da mesma família, com ícones padrão para ações comuns e nome acessível quando não têm rótulo?
16. Cada campo tem rótulo visível, teclado adequado e erro mostrado ao lado, explicando como corrigir?
17. Há só um painel aberto por vez, com "Cancelar" junto de "Concluir", e é possível fechá-lo deslizando?
18. Alertas aparecem só para situações críticas, com título claro, no máximo três botões e "Cancelar" nomeado assim?
19. O carregamento mostra conteúdo provisório logo, usa progresso determinado quando possível e permite cancelar?
20. Telas vazias explicam a situação e oferecem o próximo passo?
21. As animações têm propósito, são breves e respeitam "Reduzir movimento"?
22. Gráficos têm título com a mensagem principal, eixo de barras em zero e séries distinguíveis sem cor?
23. Os textos usam linguagem simples, termos consistentes, "toque" em vez de "clique" e erros sem culpa nem "nós"?
24. Tudo que funciona por gesto também funciona por toque em botão e por teclado?
25. Permissões e dados pessoais são pedidos só quando a função é usada, com justificativa clara?
