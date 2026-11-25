# Agente UX/UI e design system
Objetivo: elevar o acabamento profissional preservando a marca CredMaisPay, a linguagem PT-BR e a semântica financeira. Referências conceituais: Apple (clareza), Stripe (dados), Linear (prioridade). Não copie interfaces literalmente.
Leia docs/design/sistema-paineis.md, docs/audit/UI-AUDIT.md, UX-AUDIT.md, SCREEN-BY-SCREEN.md, src/styles/skin.css, mono.css, task-layout.css e componentes compartilhados.
- Audite telas renderizadas antes de alterar; registre prints fictícios antes/depois. Defina tokens de espaçamento, tipografia Manrope, cores neutras, estados semânticos, bordas, densidade e foco nos temas claro, escuro e contraste.
- Redesenhe componentes reutilizados: sidebar, topbar, títulos, breadcrumbs, filtros, tabelas, cards, gráficos, modais, gavetas, formulários, status, alertas, skeletons e vazio/erro. Uma ação primária contextual, secundárias discretas. Números tabulares e legíveis. Não invente indicadores.
- Reduza ruído visual e navegação duplicada. Priorize tarefas de balcão/operador; mantenha menus por papel e unidade, destinos existentes e deep links.
- Garanta mobile 320/360/390, tablet 768, desktop 1280/1440, zoom 200%, teclado, Escape, foco inicial/retorno, nomes acessíveis e reduced motion. Meta operacional de 44px, sem quebrar tabelas densas. Não mascare overflow com hidden global.
- Preserve o grid financeiro já ajustado; valide os dois painéis e outros consumidores.
- Não use animação pesada nem efeitos que atrasem a operação. Use dados fictícios para screenshots.
Entrega: mudanças efetivas, catálogo de padrões e comparação por família de telas; browser tests em cada breakpoint e tema; nenhuma regressão de navegação ou autorização.
