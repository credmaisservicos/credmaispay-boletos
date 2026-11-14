# Capacidade de pagamento: validação e pendências (14/11/2026)

## Entregue e em produção
- Núcleo `src/lib/capacity/analyze.ts` (30% da sobra, centavos, 3000 bps; calendário real; recorrências; sinais). Migration `202611130190` (RLS, ajustes imutáveis, versões, teto de R$ 10 nas consultas do operador). Leitura de extratos pela IA no cron `analise-ia`. Despesas declaradas no formulário da loja. Cartão "Capacidade de pagamento" no operador.
- Correções do QA independente (commit `ba108e8`): sobrenome em comum não prova titularidade; nome comercial com INVESTIMENTO/APLICAÇÃO não exclui saída; chaves Pix mascaradas distintas não se fundem; dúvidas excluídas contam como pendência.
- Seguinte (este commit): o cartão lista também dúvidas que as regras excluíram ou contaram como renda (opção "Contar como renda"); testes de apresentação, de ajuste por destinatário e de persistência das despesas declaradas (action e formulário).
- Autoaprovação: nenhum código ou função de autoaprovação lê as tabelas novas (`grep` nas migrations: só a 190 as referencia). A análise de capacidade não influencia aprovação.

## Verificação
`pnpm.cmd test`, `lint`, `typecheck` locais; SQL e build no CI. Smoke de produção e acessos anônimos foram feitos pelo QA independente (38/38 e 11/11) na versão anterior.

## NÃO implementado (pendência real)
PaddleOCR, YuNet/SFace, MiniFASNet e captura facial. Nada disso existe em produção; o painel mostra identidade "Não configurada". Motivo medido em 14/11/2026 na VPS compartilhada: 2 vCPU com load médio ≈ 1,8–2,1 (já saturado), 7,9 GB de RAM com ≈ 2,3 GB disponíveis, app com limite de 512 MB. Rodar OCR/rosto ali sem medir impacto nos outros projetos é risco real, e a avaliação anti-spoofing exige fotos impressas, telas, replay e câmeras reais que não existem neste ambiente. Próximo passo seguro: serviço isolado em contêiner próprio do projeto `crediario` com limite de CPU/RAM e fila de 1, versões/hashes/licenças dos pesos fixados, benchmark fora de horário de pico, e só então captura. Até lá, nada é "verificado".

## Limites desta validação
Sem QA visual autenticado (contas sintéticas desativadas; navegador de teste indisponível). Nenhum extrato real foi lido ainda por IA em produção.

## Auditoria visual de todas as telas (14/11/2026)
Método: servidor local em modo fictício (`ENABLE_PRODUCTION_DEMO_PREVIEW`), Chrome via CDP, 150 páginas dos 4 painéis (loja, operador, rua, cliente) em desktop 1440 e celular 390; passadas extras no tema escuro e em 320 px; detectores de rolagem horizontal, controles fora da tela, contraste, rótulos, imagens quebradas e sobreposição, mais revisão visual das capturas de celular. Dados fictícios; nada gravado em produção.
Corrigido: `/loja/clientes/importar` quebrava (arquivo `template.ts` é nome reservado do App Router); valor da parcela invisível (preto sobre preto) no cartão do app do cliente; "Agora no balcão" (título em 3 linhas, contador vazando, botão cortado); filtros do funil comercial em pílulas gigantes; título das 20 subpáginas de configurações deslocado à direita no celular; rótulos de semana em Cobranças ("21 de"); atalhos de teclado da busca empilhados; eixo do gráfico de auditoria sobreposto; e-mail do título vazando em Minha conta; "R$ 0,00" colado ao rótulo em Custos; "12textos" em Mensagens; calendário "Novembro De 2026"; valores quebrando no painel gerencial; cabeçalho de safra; mês de tesouraria; botão "Atualizar situação" com ícone solto; chips de acompanhamento da rua cortados; contraste de datas de notificações, dias de cobrança, quadrantes de risco e lançamentos cancelados.
Não corrigido / observado: anel pulsante do indicador "ao vivo" lembra um botão de opção quando o movimento é reduzido (corrigido só para essa preferência); botão flutuante "Ajuda" cobre texto à direita no celular; `/operador/suporte` avisa chave repetida só com os dados de demonstração. Sem QA autenticado com dados reais.
