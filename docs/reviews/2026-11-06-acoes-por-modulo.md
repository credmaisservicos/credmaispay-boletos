# Ações de gestão por módulo

## Escopo

Levantamento do código em 06/11/2026, sem alterar a aplicação, os dados ou a produção. O produto atende operador, loja, cliente e equipe de rua. A prioridade considerada é iniciar e manter uma operação pequena com correções rastreáveis, sem criar botões que aparentem executar funções inexistentes.

“Adicionar” abaixo significa proposta de implementação, não funcionalidade já entregue. “Organizar” significa reutilizar a ação existente em um local mais fácil de encontrar. Os itens de conveniência estão separados das lacunas operacionais. Não houve execução dos fluxos no navegador nem teste nesta etapa.

## Padrão para apresentar as ações

- Uma ação principal visível por registro, como Abrir ficha ou Continuar proposta.
- Um botão Ações reúne os comandos secundários, com texto e ícone. No celular, a lista deve caber na tela e manter alvos confortáveis para toque.
- Ordenação: consultar, editar, comunicar, exportar; depois arquivar/desativar; exclusões e estornos ao final.
- O menu varia com perfil, loja, autoria e situação. A permissão também deve ser validada no servidor e no banco.
- Exclusão, cancelamento e estorno pedem confirmação específica. Operações financeiras exigem motivo e auditoria. Mostrar o que será afetado antes de confirmar.
- Durante o envio, impedir repetição e mostrar andamento. Ao concluir, informar resultado; em erro, manter os dados preenchidos e oferecer correção.
- Arquivar retira da lista operacional, mantém o histórico e oferece Restaurar. Desativar impede novos usos. Cancelar encerra um fluxo. Estornar corrige uma movimentação sem apagar seu registro.
- Os filtros Arquivados/Inativos/Cancelados precisam corresponder ao estado real. Hoje, cliente “inativo” significa sem compra há seis meses; não é arquivamento manual.

Referência de interação: [Web Interface Guidelines](https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/command.md), especialmente semântica de botões, nomes acessíveis, foco, feedback e confirmação de ações destrutivas. Reutilizar as confirmações e estilos existentes antes de criar componentes novos: src/components/confirm-action.tsx:8.

## Mapa de inclusões e ajustes

| # | Onde | Já existe | O que adicionar ou completar | Regra |
| --- | --- | --- | --- | --- |
| 1 | Clientes — operador e loja | Listagem, ficha, importação/exportação, nova proposta com dados preenchidos; notas e etiquetas | Editar cadastro sem abrir proposta; cadastro avulso na loja; arquivar/restaurar; exclusão de cadastro nunca utilizado; editar referência pessoal sem apagar e recriar | Não alterar CPF livremente. Tratar dados de contato que autenticam o cliente com verificação. Não excluir cliente com proposta, dívida ou contrato; usar fluxo autorizado de anonimização quando aplicável. |
| 2 | Lojas e cadastros recebidos | Editar loja, desativar/reativar, gerar/revogar convite, aprovar/recusar cadastro | Devolver cadastro para correção, receber nova versão vinculada e reanalisar recusa. Organizar acesso a editar/desativar no menu da loja | Manter versões, motivo e responsável. Arquivar loja já é atendido funcionalmente pela inativação; não criar um segundo estado sem necessidade. |
| 3 | Solicitações, rascunhos e fichas | Retomar rascunho/complementação, reenviar, cancelar, transferir vendedor; ficha descartar/restaurar | Descartar explicitamente rascunho abandonado no servidor; localizar fichas descartadas com filtro e paginação. Como organização posterior: arquivar/restaurar encerradas e duplicar como nova proposta | Nunca copiar aprovação, aceite, assinatura ou consentimento para uma proposta nova. Não excluir solicitação enviada ou analisada como se fosse rascunho. |
| 4 | Produtos, variações e estoque | Criar/editar/desativar/reativar, fotos e variações, ajustes e histórico de estoque | Duplicar produto; excluir produto nunca utilizado; estorno de estoque vinculado à movimentação original | A inativação já funciona como retirada do catálogo. Duplicação não copia saldo nem histórico; ajuste compensatório existente pode continuar para os demais casos. |
| 5 | Usuários, equipe da loja e equipe de rua | Nome/perfil, desativar/reativar, convites, sessões e MFA; agente de rua edita dados e taxas | Troca verificada de e-mail de acesso; transferência de vendedor entre coordenadores na interface; atalhos explícitos para cancelar convite via desativação | Preservar último administrador e autoria dos registros. Não apagar usuário com histórico. Reenvio de convite já existe e deve ser reaproveitado. |
| 6 | Boletos — parcelas, acordos e mensalidades | Registrar, abrir e importar | Corrigir/substituir link e linha digitável lançados incorretamente | Somente em aberto, com motivo e histórico. Trocar o cadastro local não cancela cobrança no banco; essa consequência precisa ficar explícita. |
| 7 | Pagamentos, acordos e comissões | Baixa manual; desfazer baixa de parcela comum/entrada; acordo sem pagamento pode ser cancelado; comissão pode ser marcada paga | Desfazer baixa manual de parcela de acordo; estornar marcação incorreta de comissão paga e registrar a correção | Preservar movimento original. Não estornar pagamento bancário ou valor já repassado por uma edição genérica. Parcela comum e entrada já têm estorno. |
| 8 | Cobranças e promessas | Contato, envio, promessa cumprida/cancelada, perda e desfazer perda | Corrigir data de promessa/retorno; reabrir promessa encerrada por engano | Não apagar contato registrado nem substituir o histórico de tentativas. |
| 9 | Lembretes automáticos de cobrança | Ver estado/tentativas e reagendar falha | Cancelar/reagendar envio ainda programado; orientar recuperação de envio preso | Enviado é histórico. Antes de repetir processamento de resultado desconhecido, conferir o provedor para evitar duplicidade. Lembrete pessoal já pode editar/concluir/reabrir/excluir. |
| 10 | Conciliação | Conferir com anotação, reconsultar repasse, exportar | Consultar histórico de conferidos e reabrir conferência equivocada | Marcar como conferido não efetua devolução, crédito ou baixa. Vinculação assistida de cobrança desconhecida pode ser uma etapa posterior, com confirmação financeira explícita. |
| 11 | Mensalidades e setup | Gerar cobrança, baixa, cancelar e reabrir baixa manual | Corrigir valor/vencimento de fatura aberta quando houve erro de lançamento | Com cobrança emitida, tratar substituição/cancelamento antes do ajuste. Tarifa nova da loja não modifica fatura antiga automaticamente. |
| 12 | Materiais de divulgação | Publicar, editar título/datas/público, desativar/reativar | Editar orientação, legenda e tipo; substituir arquivo; remover publicação/arquivo incorreto | Desativar hoje não remove o arquivo público. Exclusão precisa confirmar e tratar registro e Storage, mantendo rastreabilidade. |
| 13 | Comunicados e avisos | Editar texto/título/datas, reagendar/cancelar comunicado; remover aviso do cliente | Corrigir destinatários antes da publicação; editar tipo/tom do aviso ao cliente; duplicar como nova publicação, se útil | Após envio, cancelar e criar nova publicação em vez de alterar o público histórico. |
| 14 | Atendimento | Loja abre/responde/encerra e já reabre ao responder; cliente reabre/avalia; operador responde | Operador reabrir pedido do cliente e encerrar sem reenviar resposta; preservar complementos/respostas anteriores; cliente cancelar pedido ainda não atendido e complementar mensagem | Não sobrescrever resposta antiga ao adicionar outra. Não excluir conversa como correção. |
| 15 | Notificações | Todas/não lidas, marcar todas, abrir; sino já marca individual ao abrir | Marcar uma sem abrir; voltar a não lida; arquivar/restaurar; ações em lote sobre seleção explícita | Estado por usuário. Arquivar notificação não apaga venda, pagamento, auditoria ou outro registro de origem. |
| 16 | Documentos e anexos do cliente | Baixar contrato/recibo/extrato; enviar comprovante; loja consulta documentos ativos/substituídos | Cliente consultar e baixar seus anexos enviados; complementar/substituir anexo com histórico e controle de acesso | Documento assinado e comprovante entregue não recebem exclusão livre. Preservar versões, acesso autorizado e auditoria. |
| 17 | Modelo de contrato | Salvar nova versão, manter contratos anteriores; regenerar contrato ainda sem aceite | Histórico de versões na interface, prévia preenchida antes de salvar e reutilizar versão antiga como nova | Nenhuma mudança retroativa em documento aceito. Reutilizar versão significa publicar nova versão, não sobrescrever a anterior. |
| 18 | Feriados e configurações | Feriado adicionar/remover; configurações salvar, rascunho recuperar/descartar e histórico | Editar nome/data do feriado; consultar contexto da alteração no histórico. Reversão de valor de configuração só por nova edição revisada | Evitar reset global e restauração cega de parâmetros financeiros ou segurança. |
| 19 | Pedidos de privacidade e auditoria | Registrar/atender/negar, exportar, anonimizar com restrições; consultar eventos | Corrigir erro de registro e reabrir encerramento equivocado de pedido, preservando original, resposta e prazo | Não editar/apagar evento de auditoria ou segurança. Não oferecer desfazer anonimização como ação. |
| 20 | Relatórios e filtros | Período, base, colunas e CSV; fila já possui filtros salvos com exclusão | Como conveniência posterior: salvar configuração de relatório, renomear/duplicar/excluir o modelo salvo e reaplicar filtros | Modelo salvo pode ser excluído; os dados financeiros de origem não. Não é bloqueador operacional. |

## Evidências no código

### Cadastro, propostas, catálogo e acesso

- Cadastro de cliente sem formulário independente: src/app/loja/clientes/[id]/page.tsx:40; atualização atual junto da proposta: src/app/actions/applications.ts:151.
- Cliente “inativo” é sem compra há seis meses: src/app/loja/clientes/page.tsx:63.
- Referências só adicionar/remover: src/app/loja/clientes/[id]/page.tsx:94; src/app/actions/wave5.ts:26.
- Retomada de proposta em rascunho/complementação: src/app/loja/solicitacoes/nova/page.tsx:40. Cancelamento já existe: src/app/loja/solicitacoes/[id]/page.tsx:334.
- Fichas já descartam/restauram: src/app/loja/fichas/page.tsx:86; consulta limitada a 200: src/app/loja/fichas/page.tsx:27.
- Produto já edita e desativa: src/app/loja/produtos/page.tsx:109. Variações removidas são inativadas: src/app/actions/products.ts:103.
- Conta orienta procurar responsável para alterar e-mail: src/components/account-panel.tsx:16. Equipe da loja já tem gestão: src/app/actions/team.ts:22.
- Cadastro recebido de loja: src/app/operador/lojas/cadastros/page.tsx:80; aprovação: src/app/actions/store-signup.ts:253.
- Coordenador oculto no formulário do agente: src/app/operador/rua/page.tsx:39. Pagamento de comissões: src/app/actions/field.ts:146.

### Financeiro

- Cadastro do boleto desaparece após lançamento: src/app/operador/cobrancas/page.tsx:130; src/components/billing/agreement-card.tsx:50; src/app/operador/mensalidades/page.tsx:100.
- Estorno existente suporta parcela comum e entrada: src/app/actions/payment-reversal.ts:18; acordo apresenta ações só em parcelas abertas: src/components/billing/agreement-card.tsx:42.
- Promessa só oferece fechamento: src/components/billing/collection-contact.tsx:33.
- Lembretes automáticos só oferecem nova tentativa para falha: src/app/operador/cobrancas/lembretes/page.tsx:114.
- Conferidos saem da conciliação: src/app/operador/conciliacao/page.tsx:37; ação apenas grava conferência: src/app/actions/reconciliation.ts:18.
- Mensalidade já cancela/reabre: src/app/operador/mensalidades/page.tsx:103.
- Venda e parcela já cancelam: src/app/operador/solicitacoes/[id]/page.tsx:274. Contrato só regenera sem aceite: src/components/billing/contract-card.tsx:14.
- Repasse já reenvia e reconsulta: src/app/operador/repasses/page.tsx:76.

### Conteúdo, atendimento e organização

- Material cria mais campos do que edita: src/components/operator/material-upload.tsx:49; src/app/actions/operator-edits.ts:48.
- Comunicado não edita público: src/app/actions/operator-edits.ts:123; aviso não edita tom: src/app/actions/operator-edits.ts:105.
- Modelo de contrato consulta apenas versão mais recente: src/app/operador/configuracoes/contrato/page.tsx:12; salvar cria versão: src/app/actions/contracts.ts:15.
- Feriados: src/app/operador/configuracoes/feriados/page.tsx:21; ações inserir/remover: src/app/actions/wave2.ts:148.
- Suporte da loja já reabre ao responder: src/components/support.tsx:132. Atendimento de cliente pelo operador: src/app/operador/atendimentos/page.tsx:44.
- Notificações: src/components/notification-list.tsx:20; sino marca individual: src/components/realtime-refresh.tsx:124.
- Atendimento do cliente não lista anexos próprios: src/app/cliente/(app)/atendimento/page.tsx:42; endpoint de anexo só oferece envio: src/app/api/cliente/anexo/route.ts:9.
- Pedido de privacidade só aberto oferece ações: src/app/operador/lgpd/page.tsx:72.
- Relatório configurável já exporta: src/app/operador/relatorios/montar/page.tsx:16.

## O que já está completo e precisa de organização, não recriação

Lembretes pessoais: criar, editar, concluir, reabrir, excluir. Notas do cliente: criar, editar, excluir, concluir/reabrir lembrete. Mural: criar, editar, excluir, fixar/desafixar. Metas: criar, atualizar, excluir. Respostas prontas: criar, editar, excluir. Produtos e usuários: desativar/reativar. Fichas descartadas: restaurar. Pagamento manual de parcela comum e entrada: desfazer. Mensalidade manual: reabrir. Perda contábil: desfazer. Suporte da loja: responder reabre.

## Ordem de implementação proposta

1. Menu consistente e descoberta das ações existentes; edição cadastral independente; correção de boleto; estorno de baixa de acordo; cancelamento/reagendamento de lembrete; histórico/reabertura de conciliação.
2. Cadastro de loja devolvido para correção; anexos e histórico de atendimento; materiais completos; notificações individuais; correções de comissões e promessas.
3. Arquivamento reversível, duplicações, modelos de relatório e demais conveniências. O arquivamento precisa de estado próprio onde não existe; não deve ser simulado por filtro ou pelo sumiço de um item na tela.

As correções e configurações de prontidão financeira identificadas na auditoria anterior continuam independentes deste plano de ações. Este documento não declara o banco homologado nem a operação integral pronta.
