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
