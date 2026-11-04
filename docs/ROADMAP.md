# Roadmap CredMaisPay Boletos

Lista de melhorias e novos módulos para priorizar. Nada aqui está implementado, salvo quando marcado.
Regras que continuam valendo: decisão de crédito sempre humana (sem pontuação automática), isolamento
multi-loja com RLS, dinheiro em centavos, painéis da loja e do operador separados.

Legenda de esforço: (P) pequeno, (M) médio, (G) grande. (B) depende da API do banco CredMaisPay.

## Já entregue nesta rodada
- Backup diário do banco com retenção de 14 dias e teste semanal de restauração.
- Saúde do sistema: rotinas, filas e alerta por e-mail aos operadores.
- Verificação em duas etapas (TOTP), exigida no app e no banco para quem ativar.
- Régua de cobrança configurável (antes e depois do vencimento), multa e juros com valor atualizado.
- Relatórios financeiros mensais e carteira por faixa de atraso, com CSV.
- Portal do cliente final por link seguro (carnê, boletos, linha digitável, valor atualizado, Pix da entrada).
- Renegociação de dívidas (acordos) preservando o repasse da loja.
- Central de notificações, papéis da equipe do operador e contrato com aceite digital.
- Restrição interna de CPF (só aviso na análise), chamados de suporte loja ↔ CredMaisPay, histórico de
  contatos e promessas na fila de cobrança, e modelos editáveis dos lembretes por e-mail e WhatsApp.

## Novos módulos

1. Emissão automática de boletos na conclusão da venda (G, B).
2. Conciliação bancária: extrato × parcelas, entradas, repasses e mensalidades (G, B).
3. Renegociação de dívidas com acordo e aprovação humana (feito, com lembretes, vencidas e carnê) (G).
4. Juros e multa por atraso configuráveis (feito; aplicação no boleto depende do banco) (M).
5. Portal do cliente final: carnê, segunda via e Pix por link seguro (feito; 2ª via com novo boleto depende do banco) (G).
6. Contrato do crediário com aceite digital do cliente e registro de evidências (feito) (G).
7. Relatórios financeiros: receita da CredMaisPay, inadimplência, carteira por loja (feito) (M).
8. Central de notificações dentro do sistema (sininho) para loja e operador (feito) (M).
9. Equipe do operador com papéis: analista, financeiro, administrador (feito) (M).
10. Lista de restrição interna de CPFs, marcada manualmente, com aviso na análise (feito) (M).
11. Comunicação com o cliente: modelos de e-mail e WhatsApp editáveis pelo operador (feito) (M).
12. Cobrança extrajudicial: fila de cobrança manual com tarefas e histórico de contato (feito: contatos e promessas) (G).
13. Tickets de suporte entre loja e CredMaisPay, vinculados à solicitação (feito) (M).
14. Programa de indicação de lojas e comissão diferenciada por loja (M).
15. API pública para lojas integrarem o PDV (chaves por loja, webhooks) (G).

## Painel da loja: 50 melhorias

1. Simulador rápido de parcelas antes de abrir a ficha (P).
2. Upload pela câmera do celular com recorte e compressão (M).
3. Preenchimento do endereço pelo CEP (P).
4. Rascunho salvo automaticamente durante o preenchimento (M).
5. Gráfico de vendas e repasses por mês na visão geral (M).
6. Comprovante de repasse em PDF (M, B).
7. Envio do carnê e do Pix da entrada ao cliente por link ou e-mail (M).
8. Aviso de aprovação perto de vencer (P).
9. Histórico de alterações dos dados da loja e da equipe (P).
10. Primeiro acesso guiado e ajuda contextual (M). (feito: cartão "Primeiros passos" na visão geral para o responsável)
11. Validação de CPF e telefone com mensagem no próprio campo (P).
12. Duplicar solicitação recusada com outras condições em um clique (P).
13. Filtro por período e valor na lista de solicitações (P).
14. Paginação real nas listas (sem limite de 500) (M).
15. Exportação CSV de solicitações e clientes (P).
16. Etiqueta "cliente recorrente" com histórico de pagamentos na loja (P).
17. Aviso quando o cliente tem parcelas vencidas em outra compra da mesma loja (P). (feito: na solicitação e na nova solicitação, só informativo)
18. Impressão do carnê em formato bolso (meia folha) (M).
19. QR code do Pix da entrada no carnê impresso (P).
20. Status da entrada em destaque na lista de vendas (P).
21. Linha do tempo da venda: aprovação, venda, pagamentos, repasses (M).
22. Busca global (cliente, protocolo, CPF) no topo do painel (M).
23. Atalho "Nova solicitação para este cliente" na ficha do cliente (feito) e na busca (P).
24. Contador de tempo de espera visível para o cliente aguardando na loja (P). (feito: detalhe, lista, visão geral e filtro "Cliente na loja")
25. Notificação no navegador quando sair a decisão (M).
26. Modo escuro (M).
27. Tamanho de fonte ajustável e alto contraste (P).
28. Mensalidade: histórico de pagamentos com comprovante (P).
29. Mensalidade: aviso por e-mail antes do vencimento (feito para o setup: 5 e 1 dia antes do bloqueio, com o Pix) (P).
30. Equipe: permissões finas para funcionário (ver repasses, cancelar) (M).
31. Equipe: remover convite pendente (P).
32. Equipe: registro de último acesso e dispositivo (P).
33. Perfil: pré-visualização do carnê com a logo antes de salvar (P).
34. Perfil: validação do CNPJ na Receita (consulta externa só com contrato) (M).
35. Repasses: agrupamento por dia e por venda (P).
36. Repasses: previsão por mês (calendário de recebimentos) (M).
37. Repasses: saldo total recebido por cliente (P). (feito: somado no banco sobre todo o filtro)
38. Cancelamento de solicitação com motivos padronizados (P).
39. Documento: indicação de qualidade (arquivo ilegível) pelo operador, visível à loja (P).
40. Documento: limite de tamanho e formato explicados antes do envio (P).
41. Ficha: campos de referência pessoal (quando o produto pedir) (M).
42. Ficha: salvar e continuar em outro dispositivo (M).
43. Mensagens da CredMaisPay para a loja na própria solicitação (chat simples) (M).
44. Avaliação do atendimento da análise (P).
45. Página de "como funciona" com regras de comissão, repasse e mensalidade (P).
46. Avisos de manutenção programada (P).
47. PWA instalável no celular da loja (M).
48. Modo offline para consulta de carnês já abertos (G).
49. Acessibilidade: revisão completa com leitor de tela (M).
50. Pesquisa de satisfação trimestral com a loja (P).

### Painel da loja: onda de 30 melhorias (migration 202611040081_store_wave.sql) (feito)

1. Visão geral: gráficos de vendas e repasses por mês e cartões de hoje somados no banco (`store_home_summary`).
2. Visão geral: taxa de aprovação e tempo médio de resposta (90 dias) calculados no banco.
3. Visão geral: vendas com parcela em atraso contadas no banco.
4. Saúde da carteira: tempo médio de preenchimento calculado no banco (`store_fill_time`).
5. Produtos, estoque e nova solicitação leem todas as variações, página por página.
6. Repasses: busca por cliente/protocolo sobre todos os repasses e total por cliente somado no banco (`store_payout_by_customer`).
7. Visão geral: lembretes de clientes vencidos em "Precisa da sua ação".
8. Menu: contador de solicitações na vez da loja (`store_pending_actions`, aprovações vencidas ficam de fora).
9. Cronômetro "cliente aguardando" na lista de solicitações e nas recentes.
10. Solicitações: filtro "Cliente na loja".
11. Visão geral: cartão "Esperando na loja".
12. Botões Ligar e WhatsApp na solicitação; Ligar na ficha do cliente.
13. Copiar protocolo na solicitação.
14. Simular a partir da ficha do cliente abre a solicitação já com o cliente.
15. Nova proposta também para solicitações canceladas.
16. Solicitações: atalhos de período (hoje, 7 dias, este mês).
17. Clientes: exportar CSV com todos os filtros aplicados.
18. Clientes: filtro "Com lembrete".
19. Aviso de parcela atrasada em outra compra da loja (informativo).
20. "Precisa da sua ação": entradas não pagas e contratos sem aceite há mais de 2 dias.
21. Primeiros passos da loja nova.
22. Clientes: filtro "Aniversário hoje" e aviso na visão geral.
23. Telas vazias com explicação e próximo passo (solicitações, clientes, repasses, recebíveis, extrato de consultas).
24. A receber: gráfico dos próximos 12 meses e mês atual em destaque.
25. Caixa do dia: atalhos "Ontem" e "Hoje".
26. Solicitação: explicação do status atual e tempo desde o envio.
27. Celular: solicitações e clientes em cartões.
28. Celular: alvos de toque de 44px e foco visível.
29. Impressão limpa da solicitação (botão Imprimir, sem formulários).
30. Celular: ações do cabeçalho empilhadas e avisos com espaçamento igual.

## Painel do operador: 50 melhorias

1. Checklist de análise por solicitação, com itens conferidos registrados (M).
2. Visualizador de documentos ao lado da ficha (M).
3. Atalhos de teclado e "próxima da fila" após decidir (feito: a/x/i/d/n na análise em sequência, sem enviar a decisão) (P).
4. Modelos de motivo para recusa e pedido de informação (P).
5. Meta de tempo de análise com indicador por operador (M).
6. Visão 360 do CPF em todas as lojas (somente leitura) (M).
7. Ações em lote: boletos, baixas, reenvio de repasses (M).
8. Saúde do sistema (feito) com histórico das últimas falhas (feito) (P).
9. Auditoria com exportação CSV (feito: todas as páginas, filtros rápidos Dinheiro/Crédito/Acesso) (P).
10. Dupla confirmação e alerta ao mudar a conta de recebimento da loja (P).
11. Atribuição de solicitação a um operador específico (M).
12. Comentários internos na solicitação (não visíveis à loja) (P).
13. Comparação lado a lado da proposta e das condições aprovadas (P).
14. Sugestão de condições a partir da política (sem pontuação; só regras fixas) (M).
15. Limite de crédito por cliente definido manualmente (M).
16. Bloqueio manual de cliente com motivo (P).
17. Painel por loja com carteira, inadimplência e repasses (M).
18. Ranking de lojas por volume e por atraso (P).
19. Filtro da fila por loja e por valor (P).
20. Notificação sonora/visual de nova solicitação na fila (P).
21. Relatório diário por e-mail para o operador (M).
22. Configuração de horários de atendimento (fila mostra fora do horário) (P).
23. Reabrir análise de solicitação recusada por engano (com auditoria) (M).
24. Edição das condições aprovadas antes da venda (nova decisão registrada) (M).
25. Tela de vendas com filtros e exportação (P).
26. Cancelamento parcial de venda (algumas parcelas) com reflexo no repasse (M).
27. Estorno de baixa manual com motivo (M).
28. Registro de contato com o cliente (ligação, mensagem) na parcela vencida (P).
29. Agenda de cobranças do dia (P).
30. Cadastro de lojas com dados completos e documentos da loja (M).
31. Contrato da loja (aceite dos termos de uso) (M).
32. Comissão por loja (exceção à comissão global) (M).
33. Mensalidade por loja (isenção, desconto, plano) (M).
34. Desbloqueio manual temporário da loja com prazo (P).
35. Histórico de bloqueios e desbloqueios (P).
36. Redefinir 2FA de um usuário que perdeu o celular (com auditoria) (M).
37. Forçar 2FA para todos os operadores (P).
38. Sessões ativas e encerramento remoto (M).
39. Log de acesso por usuário (login, IP aproximado) (M).
40. Configuração dos lembretes (texto, dias) pela tela (M).
41. WhatsApp: teste de envio e status por mensagem (feito parcialmente) (P).
42. WhatsApp: fila de mensagens com reenvio (P).
43. E-mail: verificação de domínio e taxa de entrega (P).
44. Painel gerencial com comparação entre períodos (P).
45. Exportação do painel gerencial em CSV/PDF (P).
46. Gráficos de aprovação e inadimplência ao longo do tempo (feito: painel gerencial, safra, ficha da loja e repasses) (M).
47. Busca global no painel do operador (M).
48. Modo escuro (M).
49. Ajuda interna com o procedimento de cada tela (P).
50. Treinamento: ambiente de demonstração com dados fictícios (M).

### Painel do operador: onda de conciliação e números exatos (feito)

- Webhook do banco grava o valor da cobrança consultada na API (Pix) e marca divergência com o corpo; o evento guarda cobrança e valor.
- Conciliação: cobrança desconhecida, pago em duplicidade, pagamento não baixado, confirmação de repasse sem par e repasse parado; "Marcar como conferido" (financeiro) com nota e auditoria; exportação CSV; contagens na Saúde, na Caixa de entrada e no Painel gerencial.
- Exportações sem corte em 1000 linhas: auditoria, montar relatório, vencidas, modelos do lote, lojas e repasses.
- Totais no banco: safra e provisão dos Relatórios financeiros, vendas do mês nos Indicadores, tempo de análise por operador.
- Repasses: valores por situação, gráfico mensal, aviso de repasse parado, filtro por período e busca por protocolo/cliente, CSV.
- Gráficos mês a mês: vendido e taxa de aprovação (painel), atraso 30+ por safra, vendido e vencido da loja.
- Cancelamentos com resumo; Saúde com horário da verificação e botão Atualizar; estados vazios que explicam o próximo passo.

## Cobrança e financeiro: 50 melhorias

1. Régua de cobrança configurável (feito: dias; canais seguem e-mail e WhatsApp) (M).
2. Segunda via automática ao vencer (M, B).
3. Repasse em lote diário por loja (feito: opção em Configurações, desligada por padrão) (M, B).
4. Tela de conciliação de webhooks e eventos pendentes (feito: /operador/conciliacao, com conferência auditada e CSV) (M).
5. Estorno e devolução com motivo (M, B).
6. Previsão de caixa da CredMaisPay em 30/60/90 dias (M).
7. Segurar repasse quando a conta da loja mudou há menos de 24 h (P).
8. Mensalidade recorrente por Pix automático ou boleto (M, B).
9. Alerta de pagamento divergente na fila (feito na saúde) (P).
10. Fechamento mensal com relatório para a contabilidade (M).
11. Nota fiscal de serviço da mensalidade (integração com emissor) (G).
12. Recibo de pagamento para o cliente final (P).
13. Desconto para pagamento antecipado de parcelas (M).
14. Quitação antecipada da venda com cálculo do saldo (M).
15. Pagamento parcial de parcela (M).
16. Pagamento de várias parcelas de uma vez (feito: um Pix para as vencidas escolhidas, no app e no link de pagamento) (M, B).
17. Pix copia e cola para parcelas (alternativa ao boleto) (M, B).
18. Cartão de crédito como meio de pagamento (G).
19. Juros e multa calculados no recebimento (feito) (M).
20. Carteira por faixa de atraso (aging) (feito) (P).
21. Provisão para devedores duvidosos (relatório) (M).
22. Baixa automática por arquivo de retorno do banco (G, B).
23. Agendamento de repasses em dias fixos da semana (P).
24. Valor mínimo para repasse (acumula até atingir) (feito no repasse agrupado) (P).
25. Extrato da loja: créditos (repasses) e débitos (mensalidades) (M).
26. Compensação de mensalidade no repasse (com autorização da loja) (M).
27. Relatório de comissão por loja e período (P).
28. Relatório de acréscimo recebido por período (P).
29. Exportação contábil (CSV padronizado) (P).
30. Dupla aprovação para baixas manuais acima de um valor (M).
31. Limite diário de repasses (proteção) (P).
32. Reprocessamento seguro de webhooks com falha (M).
33. Painel de tarifas bancárias pagas (B) (M).
34. Simulação de impacto ao mudar comissão ou taxas (P).
35. Histórico de taxas e comissões vigentes por data (P).
36. Cálculo de CET para o cliente no carnê (M).
37. Aviso de feriados no vencimento (ajuste para dia útil) (M).
38. Calendário de vencimentos por loja (P).
39. Cobrança de entrada por boleto além do Pix (M, B).
40. Expiração e renovação automática do Pix da entrada (P).
41. Conferência de duplicidade de pagamento (feito: lista "Pago em duplicidade" na conciliação e na saúde) (M).
42. Devolução automática de pagamento em duplicidade (G, B).
43. Relatório de vendas canceladas e motivos (P).
44. Tabela de inadimplência por loja com tendência (P).
45. Alerta de loja com atraso acima da média (P).
46. Bloqueio de novas vendas da loja por inadimplência alta (regra manual) (M).
47. Integração com birôs de cobrança (só com contrato) (G).
48. Negativação manual (só com contrato e regra jurídica) (G).
49. Painel do caixa diário: entradas e saídas (M).
50. Auditoria financeira completa por centavo (trilha de cada valor) (M).

## Plataforma e segurança: 50 melhorias

1. 2FA (feito) e 2FA obrigatório para operadores (P).
2. Backup diário (feito) e cópia externa criptografada (fora do VPS) (M).
3. Monitoramento (feito) e uptime externo com alerta (P).
4. Ambiente de homologação com sandbox do banco (M).
5. Limite de tentativas no login e nas ações sensíveis (M).
6. LGPD: termo, exportação e anonimização de dados do cliente (G).
7. Logs estruturados centralizados com retenção (M).
8. Índices e paginação para as listas grandes (M).
9. PWA (M).
10. Testes automatizados dos fluxos críticos (somente se solicitado) (G).
11. CI com lint, typecheck e build a cada push (feito no GitHub Actions) (P).
12. Deploy sem indisponibilidade (dois containers e troca) (M).
13. Rollback com um comando para a versão anterior (P).
14. Migrations versionadas com verificação automática do que falta aplicar (P).
15. Política de senha e expiração de sessão configuráveis (P).
16. Alerta de login de novo dispositivo (M).
17. Cabeçalhos de segurança completos (CSP de scripts) (M).
18. Varredura de dependências vulneráveis (P).
19. Rotação periódica das chaves (Resend, banco, cron) com procedimento (P).
20. Segredos fora do arquivo do servidor (cofre) (M).
21. Cloudflare: WAF e limite de requisições nas rotas públicas (P).
22. SSL Full (strict) entre Cloudflare e VPS (P).
23. Proteção contra robôs no login (Turnstile) (P).
24. Criptografia em repouso dos documentos sensíveis (M).
25. Expiração automática de documentos após prazo legal (M).
26. Trilha de auditoria imutável (append-only) (M).
27. Relatório de acessos a documentos por cliente (P).
28. Monitor de uso de disco, memória e CPU do VPS (P).
29. Limpeza automática de logs antigos (P).
30. Alerta de certificado perto de expirar (P).
31. Status page pública simples (P).
32. Separação de bancos por ambiente (prod/homolog) (M).
33. Réplica de leitura para relatórios (G).
34. Cache de páginas pesadas (painel gerencial) (M).
35. Otimização de imagens e logos (P).
36. Internacionalização de datas e moeda centralizada (P).
37. Documentação técnica de operação (runbook) (P).
38. Procedimento de incidente e contato de plantão (P).
39. Teste de restauração mensal completo em ambiente separado (M).
40. Retenção de backups em camadas (diário, semanal, mensal) (P).
41. Fila de jobs dedicada em vez de cron por minuto (M).
42. Idempotência em todas as ações de dinheiro (revisão) (M).
43. Revisão periódica de RLS com testes manuais documentados (P).
44. Feature flags para liberar funções por loja (M).
45. Telemetria de uso das telas (sem dados pessoais) (M).
46. Página de termos e privacidade (P).
47. Consentimento registrado por versão do termo (M).
48. Exportação completa dos dados da loja ao encerrar contrato (M).
49. Encerramento de loja com arquivamento dos dados (M).
50. Plano de continuidade: restaurar o sistema em outro servidor (M).

## App do cliente: onda de 30 melhorias (feito, migration 202611040087)
- Sessão não cai quando o banco falha: o app mostra "Não foi possível carregar, tentar de novo" em vez de pedir login; telas de carregando e de erro próprias.
- Pix com QR code (parcela, quitação e entrada), código em campo de texto quando o copiar falha, atualização automática a cada 12 s até 15 min e aviso "Pagamento recebido".
- Pix também nas parcelas do acordo (baixa automática pelo webhook, com repasse da loja igual à baixa manual) e nas parcelas pelo link do portal.
- Selo "Comprovante em análise", cálculo "original + multa + juros = hoje" com as taxas da política, "Quitar tudo hoje" com o desconto real de cada compra.
- "Já paguei por fora" na entrada e no acordo; recibos da entrada e do acordo; link "Recibo" no histórico e nas parcelas pagas.
- Frequência e taxa aplicada no resumo da compra; eventos do acordo na linha do tempo; total pago do portal pelo valor recebido.
- Comprovante anexado no próprio formulário do Atendimento; código de login enviado sozinho ao completar 6 dígitos (aceita colar); "Lembrar CPF neste aparelho" opcional e mascarado.
- Ponto "Novo" em Mais/Avisos; avaliações sem estrela pré-marcada e em fieldset acessível; barras de progresso e gráfico mensal legíveis por leitor de tela; ícones no lugar de emojis.
- Aviso "Sem conexão"; service worker com cache só para arquivos estáticos, ícones e fontes; página offline com o último código copiado (pode estar desatualizado).
- "Ocultar valores" e texto grande aplicados antes da primeira pintura (cookie lido no servidor), inclusive no histórico de pagamentos.
- Portal por link com código de barras, compartilhar e "vence em X dias".

## Loja e análise: onda de UX (feito, migration 202611040091)
- Envio de documentos: fotos reduzidas no navegador (lado maior até 2000 px, JPEG ~85%, abaixo de ~3 MB; PDF vai como está), checklist visual (identidade, endereço, extratos, renda) e aviso de foto escura ou tremida, no balcão e no envio pelo celular.
- Pré-checagem da IA no balcão: cada documento anexado é conferido em segundos (legível? confere com a ficha? comprovante com mais de 90 dias?), com o mesmo modelo e as mesmas regras de provedor do parecer (PDF só no Anthropic). Só sugestão, nunca impede o envio; limite de 40 por hora e 300 por dia por loja; cada leitura fica em `audit_events` (`document.ai_review`). Resultado ao lado de cada documento, para a loja e para o operador.
- "Tempo médio de análise agora" (mediana das últimas 3 horas, ou de hoje, calculada no banco) na nova solicitação e nas solicitações enviadas.
- Análise: achados da IA com a etiqueta do tipo de documento, pré-checagens com atenção no parecer e botão "Pedir o que a IA apontou", que preenche o pedido de informação (o analista edita e envia).
- Venda em uma tela (`/loja/solicitacoes/[id]/venda`): confirmar a venda e mostrar o QR do Pix da entrada e o QR do link do cliente (aceite do contrato no celular), com status ao vivo; botão para enviar o link e o Pix pelo WhatsApp da CredMaisPay (no máximo 3 envios a cada 10 minutos, auditado).
- Cancelamento: motivos padronizados (lista + detalhes opcionais) e prévia do efeito (parcelas e lembretes cancelados, parcelas pagas e repasses mantidos, situação da entrada). Sem estorno e sem cancelamento parcial.
- Consultas de crédito: pacotes "Análise rápida" e "Completa" (itens escolhidos pelo administrador em Configurações → Consultas de crédito), total e saldo depois da consulta antes de confirmar, alerta de saldo baixo (aviso no sino ao cruzar o limite e faixa na tela; padrão R$ 30,00, ajustável pela loja, 0 desliga).
- Pendências: o link do cliente gerado na venda em uma tela substitui o da mensagem de boas-vindas (o banco guarda só o hash do token); a pré-checagem não roda para documentos de solicitações já decididas.
## Onda de pagamentos sem atrito (feito, migration 202611040094)
- Link de pagamento sem login em todo lembrete (e-mail e WhatsApp): `/pagar/<token>`, válido por 7 dias, só o hash fica no banco. Abre o Pix da parcela (com multa e juros de hoje), das parcelas do acordo ou de várias vencidas juntas. Com o Pix do banco configurado, parcelas sem boleto também recebem lembretes (só dos últimos 2 dias, sem rajada de lembretes antigos). O boleto continua igual quando existe; o texto ganha "Prefere Pix?" e o campo `{{link_pix}}`.
- Um Pix para várias parcelas vencidas (app do cliente e link de pagamento): o banco calcula o total, recalcula ao anexar e dá baixa em cada parcela pelo caminho normal (repasse da loja igual). Valor menor ou parcelas alteradas vão para revisão (`amount_below_bundle`, `bundle_installments_changed`, também na Conciliação).
- Aviso "Repasse enviado" para a loja (sino e push) com o valor, quando o banco confirma o repasse. Sem WhatsApp para a loja (as lojas não usam WhatsApp).
- Repasse diário agrupado por loja (Configurações, desligado por padrão, com valor mínimo): uma transferência por loja por dia com a soma dos repasses pendentes; cada repasse fica ligado à transferência; webhook, repasse parado e "Reenviar" valem para a transferência inteira (mesma chave quando parado, nova só após falha definitiva).
- Promessa de pagamento: lembrete ao cliente no dia (WhatsApp/e-mail com o link de pagamento, respeitando os bloqueios de contato) e, sem pagamento até o fim do dia, a promessa fica "não cumprida" e o cliente volta ao topo da Cobrança do dia.
- Ofertas de acordo no app (Configurações, desligadas por padrão): até N parcelas, parcela mínima, atraso máximo e desconto opcional na multa e nos juros, sem juros novos. O cliente pede com um toque; o pedido aparece em Cobrança do dia com os termos prontos e uma pessoa do financeiro cria ou recusa o acordo.
- Setup da loja: aviso 5 e 1 dia antes do bloqueio (sino, push e e-mail aos responsáveis) com o Pix pronto, e faixa no topo do painel da loja.
## App do cliente: entrada e avisos (feito, migration 202611040097)
- Entrar por link no WhatsApp: link de uso único (só o hash no banco, 10 minutos, preso ao CPF, mesmo limite por hora do código). O token fica no fragmento da URL e só entra com um toque em "Entrar", então a prévia de link do WhatsApp não gasta o link. Código e biometria continuam.
- "Manter conectado neste aparelho por 30 dias" ao entrar (código, link ou biometria). Sem marcar, a sessão dura 12 horas e o cookie some ao fechar o navegador. Segurança mostra até quando cada aparelho fica conectado e desconecta um aparelho por vez.
- Pré-aprovado: ao conceder, o cliente recebe push (se ativou) e WhatsApp (telefone válido, sem opt-out), pelo cron de notificações entre 8h e 21h. O início mostra o cartão "Mostre na loja" com valor, parcelas, validade e QR code/CPF para a consulta da loja.
- Indique e ganhe: indicação que vira "qualificada" (primeira compra do amigo) ou "recompensada" avisa quem indicou por push e em Avisos; a tela mostra indicações, amigos que compraram e benefícios concedidos.
- Pendente: os totais do Indique e ganhe contam as 100 indicações mais recentes; aplicar a migration junto com o deploy do app (sem ela, as sessões continuam com 30 dias).
