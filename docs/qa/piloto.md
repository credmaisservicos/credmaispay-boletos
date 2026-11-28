# Piloto CredMaisPay

O piloto depende da aprovação do escopo e dos critérios na decisão D18. Os cenários abaixo ajudam a preparar homologação com dados fictícios e a registrar a operação depois da autorização.

## Seleção e responsáveis

- Convide de três a cinco unidades. Cubra uma ótica, uma loja de pneus B2B e uma rede que testará a matriz e pelo menos uma filial. Registre os identificadores das unidades somente no controle do piloto com acesso restrito.
- Designe um responsável pela operação, um pelo suporte e um pela conferência financeira. Antes do início, valide login, permissões, unidade ativa, formas de recebimento, parque de dispositivos e a primeira solicitação acompanhada.
- Use um canal de WhatsApp dedicado para orientar os participantes. Solicitações com documentos, dados pessoais ou informações bancárias devem seguir pela Central de Suporte, com registro do protocolo. Registre contato alternativo caso o canal fique indisponível.
- Abra uma reunião semanal com responsáveis pela validação e pelo suporte. Para cada ponto, registre ambiente, commit, fluxo, impacto, evidência sem dados pessoais, responsável, ação, prazo e estado.

## Medidas propostas para 30 dias

| Medida | Critério proposto | Como conferir |
| --- | --- | --- |
| Integridade do dinheiro | Zero erro de valor, baixa ou antecipação | Concilie entradas, parcelas, reversões e antecipações com o provedor e os documentos aceitos. Examine cada divergência. |
| Isolamento das unidades | Zero acesso indevido | Confira matriz, filial, responsável e funcionário com papéis distintos, incluindo duas abas com unidades diferentes. |
| Análise no horário de atendimento | Pelo menos 95% em até 30 minutos | Compare entrada na fila e decisão. Registre o denominador e o tratamento das fichas recebidas fora do horário. |
| Antecipações | Pelo menos 90% creditadas em até 24 horas | Compare a primeira elegibilidade com a confirmação de crédito do provedor. Registre separadamente as impedidas por análise ou conciliação. |
| Suporte crítico | Zero chamado sem primeira resposta em quatro horas | Confira horário de abertura e primeira resposta na Central de Suporte. |
| Satisfação | Nota registrada de cada unidade participante | Use a mesma pergunta e escala ao fechar o piloto. Registre quantas unidades responderam. |

Na reunião semanal, registre se o grupo continua, se uma função precisa de correção ou se o piloto deve ser suspenso. Incidentes de dinheiro ou isolamento suspendem a ampliação. A mudança para **Todas as unidades** exige aprovação do critério da D18 e evidência registrada.

## Funções e volta atrás

| Controle disponível | Desligar | Dados mantidos |
| --- | --- | --- |
| `metricas_de_uso` em Configurações › Funções em teste | Selecione **Desligada**. Confirme com código recente e confira o histórico. A próxima requisição da unidade usa a nova decisão. | Lotes, catálogo e alterações já aplicadas seguem intactos. Os eventos guardados seguem a retenção do mês corrente e dos 12 anteriores. |
| `network_fee_pix` em Configurações › Funções em teste | Selecione **Desligada** e confirme com código recente. A matriz fica impedida de reservar um novo Pix em grupo. | Os lotes existentes continuam acessíveis. Confira o estado das mensalidades e a conciliação do lote pelo identificador original. |
| Piloto de aceite e credenciamento | Siga as condições e controles próprios de [credenciamento das lojas](../contratos/lojas/00-README.md). | Ofertas, contratos aceitos e suas evidências conservam texto, hash e trilha. Confira entregas já agendadas antes de mudar a operação. |
| Fila de entrada do webhook Asaas | Siga o [roteiro de homologação Asaas](homologacao-asaas.md). Durante uma reversão, verifique os eventos persistidos e pendentes no banco. | A fila e a conciliação permanecem rastreáveis. Preserve a referência original antes de reprocessar. |

Se for preciso reverter o aplicativo, use o procedimento do release em execução e o `activate.sh` com a tag de rollback preservada na publicação. Confira a compatibilidade da imagem de rollback com as migrations já aplicadas. Depois da troca, verifique `/api/ready`, login, sessão e jornadas afetadas no host correto. Uma reversão de imagem não restaura o banco. Trate qualquer mudança de dados pelo roteiro autorizado de remediação. [Homologação](../release/homologacao.md), [runbook de incidentes](../runbooks/README.md), [remediação histórica](../release/remediacao-dados.md).

## Ensaio de desativação em homologação

No release `7f39f0f6026b`, duas unidades sintéticas testaram a importação de produtos em uma transação revertida. A unidade incluída concluiu a importação e a outra gerou uma prévia. A função ficou limitada à primeira unidade e registrou os dois eventos esperados. Depois de desativada pelo operador sintético, a unidade concluiu a nova importação, os produtos anteriores e os eventos foram preservados e a troca de estado apareceu na auditoria. O rollback da transação confirmou o mesmo estado desligado e a mesma revisão do ambiente. A operação com unidades reais aguarda a D18.

No release `6387add79f79`, um administrador com MFA nativo configurou a função sintética na tela real, com duas unidades de QA. A seleção da unidade A persistiu quando a busca passou a mostrar a unidade B. Uma segunda aba com a revisão anterior tentou ampliar a função e recebeu a recusa de alteração concorrente. A desativação removeu o vínculo do piloto e deixou duas transições, com o autor correto, no histórico. A tela recusou o papel de Loja. A função descartável foi removida, e as contas, sessões e unidades sintéticas foram desativadas.

Sete cenários principais de SQL foram executados em transações revertidas no PostgreSQL de homologação.

- O painel de métricas verificou o recorte do piloto, a preservação de eventos e a continuidade das operações após a desativação.
- O Pix em grupo continuou exibindo o lote reservado e recusou uma nova reserva após desligar `network_fee_pix`. O fixture também verificou a conciliação, o tratamento de valor divergente e a reentrega idempotente com referências sintéticas.
- O reprocessamento do webhook e o pagamento aguardando aceite passaram pelas rotinas do banco, incluindo a auditoria do resultado. A execução SQL usou eventos sintéticos e transações revertidas.
- A proposta contratual sintética exigiu código recente, conferência da credora e dos dados da unidade e outro administrador. O autor foi impedido de aprovar a própria proposta. Ao desligar o piloto da unidade sintética, a versão nova deixou de exigir aceite. O aceite anterior, a trilha e a cópia original do PDF continuaram íntegros e acessíveis.

A imagem `cd933c2348a1`, registrada para reversão, iniciou em contêiner temporário ligado à rede do banco atual de homologação. Passaram `/api/ready`, login, CSS e o redirecionamento anônimo da área administrativa. Os dois ambientes ativos permaneceram no release `6387add79f79`. O ensaio confirma o retorno técnico da imagem. A ativação para unidades reais segue condicionada à aprovação da D18 e às integrações aplicáveis. [Registro da imagem ativa](../release/registro/release-6387add79f79.md)

## Registro semanal

| Semana | Commit e ambiente | Unidades e funções | Evidência agregada e problemas | Responsável e prazo | Decisão |
| --- | --- | --- | --- | --- | --- |
| A preencher após D18 | Commit e ambiente conferidos | Identificadores internos na lista restrita | Protocolos e contagens, com acesso restrito à evidência | Registrar na reunião | Manter, corrigir, suspender ou ampliar |
