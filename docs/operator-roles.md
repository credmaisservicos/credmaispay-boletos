# Papéis do operador

As contas entram pelo Supabase Auth. O painel exige verificação em duas etapas. Quando o Termo de Responsabilidade de Acesso está em vigor para a operação, a conta aceita a versão vigente antes de acessar os módulos.

| Papel | Consultas e ações |
| --- | --- |
| Administrador | Gere equipe e configurações. Tem as capacidades de crédito e financeiro. Ações sensíveis mantêm a confirmação recente e a aprovação dupla exigidas pela rotina. |
| Analista | Analisa solicitações, registra decisões e consulta documentos de crédito por acesso auditado. |
| Financeiro | Opera pagamentos, acordos, cancelamentos, antecipações e mensalidades conforme as permissões existentes. O chat de crédito fica disponível em texto. |
| Cobrança | Consulta vendas com parcelas vencidas na área de funções. Registra contato, retorno ou promessa na parcela vencida. |
| Atendimento | Consulta e responde chamados de acesso, cadastro, sistema e outros assuntos operacionais. Chamados vinculados à solicitação, a repasses ou à mensalidade seguem seus fluxos com os responsáveis. O painel mascara CPF em texto e abre a conversa do chamado. |
| Auditor | Consulta o registro de eventos e os documentos da solicitação pela área de funções. A abertura de um arquivo é auditada e usa link de curta duração. |

Em **Equipe → Acessos por função**, o administrador convida ou administra contas de Cobrança, Atendimento e Auditoria. A confirmação recente vale por cinco minutos. Cada conta tem um vínculo. Ao desativar esse vínculo, a conta perde o acesso às suas rotinas.

Os papéis por função usam consultas próprias. As políticas e rotinas do operador legado continuam exigindo o vínculo de operador. O financeiro fica fora da leitura dos documentos de crédito, dos anexos desse chat e das pré-checagens e marcações desses arquivos.

O financeiro busca clientes por nome ou telefone e vê os dois últimos dígitos do CPF na lista, na busca global e na ficha financeira. A busca global também localiza vendas e boletos pelas referências já aceitas. A ficha financeira abre pelo identificador do cadastro e mantém compras, parcelas e carnês. Use o link atual na busca global, em vendas ou em contratos para abrir essa ficha. Na consulta de propostas em sequência e no cabeçalho do Atendimento legado, o Financeiro também vê os dois últimos dígitos. A lista de clientes de uma loja permite a busca por nome ao Financeiro. A lista e os lembretes abrem a ficha financeira pelo identificador do cadastro. Quando há cadastro associado ao atendimento, o atalho abre a ficha financeira e preserva os contatos. A ficha completa por CPF fica disponível para análise e administração. O auditor consulta o CPF na área de evidências da solicitação.

Os CSVs de parcelas vencidas e da página filtrada de indicações registram a exportação e mostram CPF mascarado ao financeiro. O CSV de parcelas preserva telefone, e-mail, protocolo, valores e situação do boleto. O administrador pode solicitar CPF completo no CSV de parcelas com confirmação recente. Em indicações, análise e administração também podem solicitar o CSV com CPF completo após confirmação recente.

A análise e a administração têm acesso aos cadastros de restrições, vínculos de identidade, limites e pré-aprovados por CPF. O acesso é aplicado nas telas e nas políticas do banco. A loja consulta ofertas pelas rotinas de atendimento e da unidade ativa.

A busca por CPF no painel de Atendimento fica com Análise e Administração. O Financeiro pode localizar o pedido por nome, loja ou protocolo. O banco entrega o CPF mascarado e as opções de contato do pedido selecionado. A consulta anterior de Atendimento segue a mesma regra. Sessões de operador leem metadados de pedidos e anexos. A abertura do arquivo continua sujeita à autorização do pedido e à auditoria. A revisão continua nas exportações e na leitura direta dos cadastros legados de clientes, propostas e contratos.
