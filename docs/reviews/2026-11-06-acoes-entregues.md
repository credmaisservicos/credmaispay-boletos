# Ações de gestão — entrega de 06/11/2026

Implementação do levantamento `2026-11-06-acoes-por-modulo.md`. Os comandos disponíveis respeitam o perfil, a autoria, a loja e a situação do registro.

## Cobertura

| Área | Ações acrescentadas |
| --- | --- |
| Clientes | Cadastro avulso, edição independente e de referência, arquivar/restaurar e excluir cadastro nunca utilizado. CPF permanece fixo; contato usado na autenticação não recebe troca silenciosa. |
| Propostas e fichas | Arquivar/restaurar encerradas, descartar/recuperar rascunhos, duplicar como novo rascunho sem aprovação, assinatura ou consentimento; fichas descartadas com filtro e paginação. |
| Catálogo e estoque | Duplicar/excluir produto nunca utilizado e estornar movimento com vínculo, motivo e trava contra repetição. |
| Cadastros de lojas | Devolver para correção e reanalisar recusa por nova versão vinculada, preservando documentos e decisão anteriores. |
| Conta e equipes | Troca do próprio e-mail pelo Auth nativo com confirmação; cancelar convite pendente; transferir vendedor entre coordenadores com histórico. |
| Financeiro | Corrigir boleto aberto; desfazer baixa manual de acordo e marcação manual de comissão com restrições bancárias; corrigir/reabrir promessa; cancelar/reagendar lembrete programado; histórico e reabertura de conciliação; corrigir fatura sem cobrança emitida. |
| Conteúdo | Edição completa e substituição/remoção de material com fila de limpeza; público de comunicado antes da publicação; tom de aviso; duplicação como publicação nova. |
| Atendimento e anexos | Histórico de respostas e complementos; encerrar/reabrir pelo operador; cancelar pedido ainda não atendido; consultar e substituir anexos próprios mantendo versões. |
| Notificações | Marcar lida/não lida, arquivar/restaurar e seleção em lote por usuário; resposta nova não herda arquivamento da resposta anterior. |
| Configurações e privacidade | Editar feriado; histórico, prévia e reutilização de contrato como nova versão; corrigir/reabrir pedido LGPD com original e prazo preservados. Novos históricos entram na exportação e anonimização autorizadas. |
| Relatórios | Salvar, reaplicar, renomear, duplicar e excluir modelos pessoais. |

## Interface e integridade

- Botão **Ações** reúne comandos secundários; diálogo nativo com foco, Escape, rótulos e adaptação para celular. Ações principais continuam visíveis.
- Arquivar não elimina dívida. CSVs acompanham os filtros de arquivamento. Operações financeiras mantêm motivo, histórico e travas transacionais.
- Pagamentos bancários, repasses tentados e envios de resultado incerto exigem tratamento específico. Uma correção local não afirma cancelar cobrança no banco.
- Arquivos anteriores de comprovantes permanecem como evidência. Materiais públicos podem continuar em cópias ou caches já existentes.

## Evidências e limites

- Revisão estática de CRM, financeiro, administração e cliente concluída, com correção dos achados de autorização, concorrência e privacidade.
- ESLint e TypeScript passaram. Build local passou; a imagem de produção é gerada pelo CI do commit publicado.
- Quatro migrations aplicadas em transação a cópia isolada do banco, com proprietários e permissões originais. Novas tabelas pessoais têm RLS; RPCs administrativas não são executáveis por `anon`.
- Prévia com dados fictícios em larguras 1440, 390 e 320 px: dez páginas por largura, sem transbordamento horizontal; menus observados dentro da tela e botões verificados com pelo menos 44 px.
- Não foram adicionadas ou executadas suítes de testes nesta entrega. Não houve envio real de e-mail, movimentação bancária ou mensagens durante a validação.
- Confirmação de troca de e-mail depende do SMTP e das configurações nativas do Supabase. Integrações bancárias e WhatsApp pendentes continuam dependências de operação; esta entrega não declara sua homologação.

Publicação: backup anterior às migrations, aplicação transacional, imagem do mesmo commit, tag de rollback e conferência de saúde. O recibo técnico é mantido no diretório privado da release no VPS.
