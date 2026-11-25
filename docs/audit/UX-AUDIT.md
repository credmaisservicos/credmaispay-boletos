# Auditoria de experiência

## Evidência de primeira utilização

A prévia da loja a 1280 px apresentou um tour de seis passos com opção de pular, sobre um painel com “Nova solicitação”, “Precisa de ação”, alertas, venda e indicadores. A 390 px, as listas de Solicitações e Fichas online renderizaram com 13 e 3 registros fictícios e sem exceder a largura do documento. O cliente manteve quatro abas e Início exibiu atalhos para parcelas, contratos e recibos, negociação e atendimento. Em Conta, a captura a 390 px mostrou hierarquia de títulos e opções por grupo, com parte do suporte abaixo da primeira dobra.

| Causa e impacto | Evidência | Recomendação |
| --- | --- | --- |
| Primeiro contato na loja tem tour, avisos, ações e indicadores competindo pela atenção. Quem chega com cliente esperando precisa reconhecer a única ação de criação | Tour e painel renderizados em desktop. O atalho existe no Início | Manter tour dispensável. Testar se pessoa nova encontra Nova solicitação e Precisa de ação sem orientação. Reordenar elementos somente se houver desvio repetido |
| Ficha de captação divide o mesmo módulo da proposta. Um rótulo genérico dificulta saber o que foi enviado para análise | A 390 px, as duas telas exibem a navegação “Solicitações” | Experimentar “Fichas online” como destino irmão e explicação curta no vazio. Manter conversão por tarefa e URL |
| A gaveta do operador bloqueia o ponteiro por backdrop, mas deixa o teclado chegar ao shell. Um analista pode sair da prévia sem perceber | No Edge, Enter sobre o nome abriu a prévia. Tab percorreu dois controles internos e saiu. Esc fechou e devolveu foco ao botão | Reutilizar diálogo modal que contenha foco e mantenha abertura nativa pelo nome. Cobrir Tab, Shift+Tab, Esc e retorno por teclado e ponteiro |
| A lista de trabalho retém o contexto até o detalhe. Mensagem de chat ou anexo segue um redirecionamento sem os filtros de origem | [Detalhe](../../src/app/loja/solicitacoes/%5Bid%5D/page.tsx#L177) · [Ação de mensagem](../../src/app/actions/store-tools.ts#L151) · [Anexo](../../src/app/api/solicitacoes/anexo/route.ts#L17) | Preservar retorno interno saneado em sucesso e erro. Testar saída por Solicitações e por Fichas online |
| Conta concentra onze caminhos relacionados. Os atalhos do Início reduzem esse custo para tarefas urgentes | Início, Conta e Pagamentos renderizados em 390 px. As três categorias de parcelas aparecem como Em atraso, A vencer e Pagos | Manter contexto de compra e atalhos. Testar descoberta antes de trocar abas. Reservar “A vencer” às parcelas sem atraso |
| Aceite e emissão aparecem juntos na comunicação da venda, ainda que um boleto esteja pendente | [Venda](../../src/app/loja/solicitacoes/%5Bid%5D/venda/page.tsx#L90) | Mostrar o próximo passo e quem age. Usar texto distinto para vencimentos consultáveis, boleto em emissão, boleto emitido e Pix Automático |
| Um portal indisponível explica a falha como link expirado. O cliente pode solicitar uma nova URL para um problema transitório | [Portal](../../src/app/c/%5Btoken%5D/page.tsx#L35) | Distinguir indisponibilidade com retomada e link inválido confirmado |
| O cadastro de rua é preenchido no aparelho de um agente, com dados de terceiros. Preenchimento automático de perfil pode trocar dados de pessoas | [Formulário](../../src/app/rua/nova/field-form.tsx#L106) | Preservar a consulta por CEP. Avaliar digitação, foco e retomada no celular com fichas sintéticas antes de habilitar preenchimento de identidade |

## Próxima rodada de usabilidade

Usar o mesmo caso sintético na comparação antes/depois. Registrar sucesso na primeira tentativa, toques, tempo e retorno após erro. Incluir uma pessoa nova e uma habituada por perfil como amostra qualitativa inicial. Verificar 360, 390, 768 e desktop, teclado, foco, leitor de tela, 200% de zoom, modo escuro e redução de movimento. As tarefas e metas estão em [Jornadas](USER-JOURNEYS.md) e [Aceitação](ACCEPTANCE-CRITERIA.md).
