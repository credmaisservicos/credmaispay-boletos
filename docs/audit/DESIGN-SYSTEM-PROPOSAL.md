# Proposta de design system

Adotar como base o [sistema dos painéis](../design/sistema-paineis.md) e o [catálogo visual](../design/catalogo.html). A proposta consolida o uso por tarefa, com hierarquia de ação e estados testáveis nas primeiras telas.

| Elemento | Contrato proposto | Aplicação piloto |
| --- | --- | --- |
| Tipografia e números | Manrope, valores comparáveis com alinhamento e números tabulares, título principal e apoio curto. Usar tamanho de apoio já documentado e validar leitura nos temas | Lista, venda e pagamento |
| Superfícies e foco | Tokens existentes para fundo, superfície, texto, borda e estados. Contorno de teclado visível nos temas. Estado com texto e ícone adjacente quando útil | Gaveta da lista e paleta |
| Ações e feedback | Ação primária verbal e contextual, secundárias discretas. Preservar posição durante loading. Erro de serviço inclui ação de retomada. Sucesso financeiro exige evidência do estado | Venda, portal e conciliação |
| Cards e tabelas | Card para pendência, status ou resumo. Tabela para comparação. Cabeçalhos semanticamente associados. Mobile com adaptação que preserva contexto e semântica | Solicitações e consultas |
| Filtros | Atalhos de tarefa visíveis, demais controles agrupados. Contagem e unidade coerentes com a lista. URL compatível com retorno e CSV | Solicitações e funil |
| Formulários | Rótulo persistente, etapas reais, formato e erro junto do campo, foco na transição e retorno preservado. Dados de terceiros pedem cuidado com autofill | Unidade, solicitação e rua |
| Modal, gaveta e menu | Priorizar elementos nativos e padrões já adotados. Estados de abertura clara, Escape, foco inicial e retorno. Scroll seguro em barras fixas | Prévia do operador e Mais móvel |
| Vazio, indisponibilidade e notificações | Distinguir “sem registros”, “sem resultados”, “indisponível”, “em conferência” e “concluído”. Incluir ação apenas quando válida para o papel e estado | Portal público e fila |

Aproveitar a priorização operacional do Linear, a rastreabilidade financeira da Stripe, a associação de filtros à vista do Notion e a ênfase em legibilidade e interação acessível da Apple. O catálogo e os componentes CredMaisPay são a referência visual para implementação. [Linear Triage](https://linear.app/docs/triage) · [Stripe Dashboard](https://docs.stripe.com/dashboard/basics) · [Notion Database Views](https://www.notion.com/help/views-filters-and-sorts) · [Apple Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md).

Aplicar primeiro em lista/gaveta, ficha/venda e pagamentos. Documentar estados reais no catálogo e generalizar só após uso em duas telas. Preservar tema, marcas, comportamento e variantes de densidade que atendem necessidades comprovadas. O alvo de 44 px é a meta interna nas ações operacionais. Validar exceções de tabela e links em texto com critérios de acessibilidade correspondentes.
