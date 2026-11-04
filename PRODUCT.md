# CredMaisPay Boletos — Produto

## Objetivo

Dar à loja um fluxo rápido para pedir análise de venda no crediário enquanto o cliente está presente. O operador recebe a solicitação, vê a loja, o cliente, o produto, o valor e os documentos, registra uma decisão e devolve os termos aprovados. A loja recebe a resposta na hora e pode concluir a venda.

## Pessoas e acesso

- **Operador CredMaisPay:** cadastra lojas, convida usuários, vê todas as solicitações, analisa documentos, aprova, recusa ou pede informações, define o percentual padrão e acompanha cobranças.
- **Responsável da loja:** cadastra proposta, vê somente seus clientes, vendas e repasses (não cobra o cliente), acompanha a análise, conclui vendas aprovadas e gerencia a operação da sua loja.
- **Funcionário da loja:** cadastra e acompanha os próprios dados da unidade.
- Cada conta pertence a uma única loja no MVP. Uma loja não pode ler dados de outra.
- O responsável da loja convida e desativa funcionários da própria loja. Responsáveis são definidos pelo operador.
- A loja consulta seus clientes, com o histórico de propostas e parcelas, e pode iniciar nova proposta com os dados já preenchidos.
- Qualquer usuário pode recuperar a senha pelo e-mail e trocar a senha em Minha conta.

## Fluxo da proposta

1. A pessoa da loja preenche cliente, contato, endereço, renda, produto, valor da venda, entrada, quantidade/valor proposto das parcelas e vencimento inicial.
2. A loja informa se o cliente está esperando. Essa informação prioriza a fila.
3. A loja anexa RG ou CNH, endereço, três extratos de meses diferentes e pelo menos um comprovante de renda. Os arquivos vão direto ao bucket privado e aceitam PDF/JPG/PNG até 20 MB cada.
4. O envio gera protocolo, auditoria e notificação persistente para cada operador. A fila e o sino atualizam em tempo real; alertas do navegador são opcionais.
5. O operador abre a ficha com loja, cliente, proposta e documentos. O sistema registra os acessos aos arquivos.
6. O operador assume a análise e decide manualmente: aprovar, recusar ou pedir informações. Recusa e pedido de informação exigem motivo.
7. Ao aprovar, o operador confirma o valor de venda, entrada, quantidade de parcelas e frequência escolhida pela loja. A taxa padrão é 12,99% mensal, 9,99% semanal ou 8,99% quinzenal; o operador pode ajustar a taxa para aquela proposta.
8. A taxa incide sobre o valor integral aprovado em cada parcela. A entrada reduz o principal parcelado, mas não altera a base da taxa. O banco salva a taxa, a frequência e o total aprovado como um retrato da decisão; centavos são distribuídos para a soma fechar exatamente.
9. A loja recebe alerta, vê os valores devolvidos e conclui a venda apenas enquanto a aprovação estiver válida.

## Vendas e boletos

- A conclusão cria a venda e parcelas com intervalo mensal, semanal (7 dias) ou quinzenal (15 dias), conforme a proposta aprovada. Dois lembretes por parcela (e-mail e WhatsApp) ficam agendados para a data de vencimento.
- Os boletos e a entrada são cobrados em nome da CredMaisPay, beneficiária dos pagamentos. O provedor é o banco CredMaisPay.
- Cada parcela pode receber URL HTTPS e linha digitável. Enquanto a emissão pela API do banco não estiver confirmada, o operador registra o boleto emitido. A loja não cobra: quem cobra é a CredMaisPay (operador).
- A entrada é cobrada por Pix da CredMaisPay, gerado ao concluir a venda (ou pelo botão na solicitação). O banco confirma o pagamento pelo webhook assinado.
- O worker do cron envia no vencimento quando o boleto estiver emitido (link HTTPS) ou, com o Pix do banco configurado, com o link de pagamento sem login (`/pagar/<token>`, 7 dias), e o canal estiver configurado. Todo lembrete leva o link de pagamento por Pix quando disponível. Resend atende e-mail; Evolution API atende WhatsApp.
- Falhas aparecem para o operador e podem ser reagendadas manualmente. Resultado de envio ambíguo não é repetido automaticamente para evitar duplicidade.
- O webhook `charge.paid` do banco dá baixa na parcela (boleto emitido pela API) ou na entrada. Cada evento é processado uma vez.

### Repasse à loja

- A CredMaisPay repassa à loja conforme o cliente paga: a entrada inteira e, a cada parcela paga, a parte do principal (venda menos entrada) daquela parcela. A CredMaisPay fica com o acréscimo.
- A parte do principal é proporcional ao valor de cada parcela, com arredondamento acumulado para a soma fechar exatamente no principal.
- O operador cadastra a conta de recebimento da loja (transferência para conta CredMaisPay ou Pix). O cron envia o repasse com chave de idempotência fixa; falhas e resultados sem confirmação ficam para revisão do operador.
- A loja acompanha o saldo a receber e o histórico em Repasses.

### Receitas da CredMaisPay sobre as lojas

- **Comissão sobre o produto:** a CredMaisPay ganha um percentual do valor do produto (padrão 5%: venda de R$ 1.000 → R$ 50). A comissão é gravada na venda quando ela é concluída e descontada dos repasses da loja, proporcionalmente em cada repasse (entrada e parcelas); a soma dos repasses fecha em valor da venda − comissão.
- **Uso do sistema:** a loja usa o sistema sem custo por 30 dias após o cadastro. No 30º dia vencem o setup (R$ 99,90, uma vez) e a primeira mensalidade (R$ 99,90); a mensalidade se repete todo mês na mesma data. Cobrança à parte, por Pix do banco CredMaisPay ou boleto registrado pelo operador. Setup em atraso por mais de 7 dias bloqueia a loja: ela só acessa Mensalidade e Minha conta, e o banco recusa novos clientes, propostas e vendas até o pagamento (desbloqueio automático). Mensalidade em atraso aparece em destaque, sem bloqueio.
- Comissão, setup, mensalidade e dias grátis ficam em Política de crédito.
- Enquanto um boleto não tiver baixa automática (registrado à mão ou pago fora do banco), o operador dá baixa manual com data e observação. A baixa gera o repasse, cancela os lembretes pendentes e fica na auditoria.

### Atraso

- Além do lembrete no vencimento, a régua envia lembretes com 3 e 7 dias de atraso por e-mail e WhatsApp, para parcelas com boleto registrado ou, com o Pix do banco, também sem boleto. O cliente pode pagar várias parcelas vencidas com um único Pix.
- O operador acompanha as vencidas de todas as lojas por faixa de atraso, com contato por WhatsApp e baixa manual.
- Multa e juros por atraso ainda não foram definidos; o valor da parcela permanece o original.

### WhatsApp

- O WhatsApp é só da CredMaisPay (dono do crediário): envia os lembretes de cobrança aos clientes e avisa o operador, em até 1 minuto, quando chega uma nova solicitação ou um reenvio, com loja, protocolo, valor e link. As lojas não usam WhatsApp.
- O operador conecta o número (QR code) e cadastra os celulares que recebem os avisos na tela WhatsApp.

### Cancelamento

- Antes da venda, a loja ou o operador cancela a solicitação com motivo (por exemplo, desistência do cliente).
- Depois da venda, só o operador cancela a venda inteira ou uma parcela, com motivo. Parcelas pagas e seus repasses são mantidos; parcelas em aberto, lembretes e a entrada pendente são cancelados. O boleto emitido no banco precisa ser cancelado também lá.
- Pagamento recebido para parcela ou entrada cancelada não gera repasse e fica para revisão do operador.

### Gestão do operador

- Painel gerencial por período (30, 90 ou 365 dias) e por loja: taxa de aprovação, tempo médio de análise, vendido, recebido, acréscimo retido, saldo em aberto, vencido e repasses. Os totais são calculados no banco.
- Auditoria com filtros por loja, tipo de evento e período, mostrando autor e detalhes de cada ação.

### Identificacao comercial no carne

- O responsavel da loja cadastra logo, razao social, CNPJ, telefone, e-mail e endereco no perfil da loja.
- O carne usa o nome comercial existente e exibe os dados cadastrados da loja que vendeu ao cliente.
- A logo e armazenada em bucket publico apenas para apresentacao; o cadastro e a alteracao sao restritos ao responsavel da loja.
- O carne autenticado permite imprimir ou salvar PDF e exibe parcelas, vencimentos, status e links/linhas digitaveis quando registrados.

## Recursos implementados

- Autenticação Supabase, convite de usuário e definição inicial de senha.
- Administração de lojas, usuários, papéis e acesso ativo.
- Cadastro e pesquisa por nome, CPF ou protocolo, dentro das permissões de cada papel.
- Propostas, envio de documento, histórico de versões, recusa e solicitação de complemento.
- Fila priorizada por cliente esperando na loja, busca, histórico e visão da solicitação.
- Decisão humana com taxa padrão, condições aprovadas, justificativa e validade.
- Parecer da IA (Claude) em cada ficha nova: sugere aprovar, recusar ou pedir informações, com os pontos que pesaram. Lê a proposta, a renda, os sinais e o histórico de pagamento do CPF, sem dados pessoais nem documentos.
- Aprovação automática opcional (Configurações): só quando a IA sugere aprovar, o CPF já pagou o mínimo de parcelas sem atraso, acordo ou baixa, não há sinal de atenção nem documento marcado e o valor financiado está no limite. Usa as condições propostas, a taxa padrão e a validade padrão. Recusas são sempre de uma pessoa.
- Equipe de rua (Operador > Equipe de rua): coordenadores e vendedores com login próprio em `/rua` no celular. O vendedor preenche a ficha com o cliente para qualquer loja parceira ativa; a ficha cai em Fichas online da loja e o pedido que a loja abrir para o mesmo CPF em até 30 dias é creditado ao vendedor. A venda feita gera a comissão do vendedor (% do valor da venda) e a do coordenador sobre a equipe, copiadas na hora da venda; venda cancelada cancela a comissão ainda não paga. O coordenador vê fichas, vendas e clientes em atraso da equipe (sem CPF, renda ou documentos); a cobrança oficial continua com o financeiro. Só o administrador cadastra e altera; o financeiro marca a comissão como paga depois de pagar fora do sistema.
- Notificação persistente e Realtime de envio e decisão, sino com não lidas e alertas desktop opcionais.
- Registro de venda, calendário de parcelas, referência de boleto, lembretes Resend/Evolution e auditoria.
- Painel de cobrança de loja e de operador.

## Integrações pendentes

- Banco/provedor contratado para emitir, cancelar, baixar e conciliar boletos.
- Conta Resend, remetente verificado, SMTP de Auth e Evolution API configurada.
- Contrato com um bureau (SPC, Serasa ou agregador) para consultar CPF/CNPJ na análise. Até lá, a aprovação automática vale só para clientes com histórico interno.
- VPS, DNS, HTTPS, backups, retenção documental e políticas de acesso de produção.

## Segurança e operação

- Isolamento no Postgres via RLS; as rotas e ações também verificam papel.
- Bucket privado; URL de leitura expira em 60 segundos e registra auditoria.
- Chaves de provedor e segredo de cron só no servidor.
- Valores monetários em centavos; percentuais em basis points.
- Consentimento do cliente é registrado antes do envio da proposta.
- A decisão de crédito permanece com operador humano.

## Cálculo das parcelas

- Taxa por parcela = arredondar(valor integral aprovado × percentual da frequência).
- Total parcelado = valor aprovado − entrada + (taxa por parcela × quantidade de parcelas).
- Exemplo mensal: R$ 1.000,00 em 10 parcelas a 12,99% resulta em 10 parcelas de R$ 229,90 e R$ 2.299,00 parcelados.
- A divisão do principal distribui eventuais centavos entre as parcelas. A tela e o carnê mostram a frequência, a taxa e os vencimentos.

## Direção visual

Seguir a referência enviada para todas as áreas: fundo cinza-claro, barra lateral branca com rótulos explícitos, barra superior curta, cartões brancos com bordas suaves e informação visível sem rolagem desnecessária. A seleção ativa usa preto; azul CredMaisPay fica para links, estados e ações secundárias. Usar tabelas, listas e painéis laterais para mostrar detalhes junto da fila, sem modais que tomem a tela. Manter formulários compactos, hierarquia clara e comportamento responsivo. Evitar brilhos, gradientes decorativos e verde-lima como cor dominante.
