# Auditoria funcional

| Fluxo | Entrada e encadeamento | Estado verificado |
| --- | --- | --- |
| Cadastros e unidade | Cadastro, convite → revisão do operador → ativação → seleção de unidade | Formulário renderizado e etapas/validação por teclado no Edge. Aprovação, ativação, sessão e persistência sem execução atual |
| Ficha e solicitação | Link público ou rua → ficha → solicitação da loja → upload → envio | Listas da loja renderizadas. Action/RPC e testes de idempotência inspecionados. Conversão e upload com banco sem execução |
| Crédito | Fila → documentos → capacidade/OCR → parecer → decisão | Fila abriu. Testes Node cobrem lógica, mocks e contratos. Decisão gravada e processamento OCR/IA sem execução atual |
| Venda e contrato | Ficha aprovada → concluir venda → link/app/balcão → aceite | Estados e rotas mapeados. A tela pode confundir carnê de vencimentos e instrumento emitido. Três caminhos descartam o resultado da emissão da entrada |
| Pagamento e cobrança | App/portal → Pix, boleto ou método disponível → webhook → conciliação, acordo e cobrança | Pagamentos renderizou com dados fictícios. Testes unitários não comprovam emissão, baixa, valores ou entrega de notificação pelo provedor |
| Antecipação e caixa | Contrato aceito e entrada elegível → aprovação → transferência e conciliação | Código, permissões e testes locais de contrato presentes. Concorrência PostgreSQL e repasse Asaas sem execução |
| Clientes, estoque e pós-venda | Cadastro/importação → catálogo/estoque → vendas pagas ou crediário → entrega e suporte | Rotas e ações mapeadas, persistência e integrações sem execução por papel e unidade |
| Equipe de rua | Nova ficha → consentimento → protocolo → fotos e acompanhamento | A rota abriu a 390 px. Envio, retomada e portal de fotos não foram executados na prévia |
| Páginas administrativas | Configuração, cadastro lojista, papéis, alertas e auditoria | Código e testes examinados. Destino `/operador` retornou 404; fila retornou 200 em prévia |

## Inconsistências de contrato

- **P1 · Exportação da loja amplia o recorte.** Tela oferece “Aguardando documentos” e repassa a opção ao CSV. O exportador não reconhece a chave e usa o conjunto geral do escopo autorizado, com CPFs completos. Compartilhar semântica dos filtros, falhar de forma explícita para opção desconhecida e testar paridade com registros sintéticos. [Lista](../../src/app/loja/solicitacoes/page.tsx#L29) · [CSV](../../src/app/loja/solicitacoes/exportar/route.ts#L10).
- **P1 · Funil pode misturar lojas e populações.** O filtro de loja restringe propostas e vendas derivadas da lista. Contratos usam contagem de aceites por período independente e erro pode virar zero. Definir se o gráfico segue a coorte das propostas enviadas ou atos do período, aplicar escopo consistente e distinguir falha de zero. [Funil](../../src/app/operador/solicitacoes/page.tsx#L57).
- **P2 · Busca por loja anunciada não chega ao filtro final.** O servidor restringe primeiro a resultados de protocolo/cliente. O filtro final inclui nome da loja, mas não recebe os registros que só atendem a esse critério. A exportação do operador usa o mesmo loader. [Loader](../../src/lib/queries/applications.ts#L38) · [Lista](../../src/app/operador/solicitacoes/page.tsx#L137) · [CSV](../../src/app/operador/solicitacoes/exportar/route.ts#L22).
- **P1 · Falha do serviço pode virar “link expirado”.** O portal converte resposta HTTP malsucedida em ausência. Validar link inválido, indisponibilidade, resposta parcial e retry sem liberar pagamento. [Portal](../../src/app/c/%5Btoken%5D/page.tsx#L35).
- **P1 · Saúde do cron incompleta.** Erros de algumas rotinas, incluindo LGPD, são logados fora da agregação de falhas. Exercitar erros por rotina e validar heartbeat, resultado HTTP e deduplicação. [Cron](../../src/app/api/cron/notificacoes/route.ts#L171).

A prévia tem dados fictícios, rota delimitada e gravações bloqueadas. Resultados de caminhos bloqueados na prévia ficam fora da avaliação de disponibilidade do ambiente autenticado. O [parecer](INDEPENDENT-REVIEW.md) contém os comandos e resultados atuais.
