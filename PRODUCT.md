# CredMaisPay Boletos

## Problema e objetivo

Lojas precisam vender a prazo (crediário) sem assumir o risco de crédito nem a cobrança. A CredMaisPay analisa o cliente enquanto ele está na loja, financia a venda, cobra as parcelas por boleto e Pix e repassa à loja o que for pago.

## Papéis

- **Operador CredMaisPay**: cadastra lojas e usuários, analisa e decide as propostas, define taxas, cobra, concilia e faz repasses. Painel em `adminboletos.sejacredmais.com` (`/operador`).
- **Loja** (responsável e funcionário): cadastra propostas, acompanha clientes, vendas e repasses; conclui vendas aprovadas. Não cobra o cliente. Painel em `crediario.sejacredmais.com` (`/loja`). Cada conta pertence a uma única loja.
- **Cliente final**: consulta compras, parcelas e paga por Pix no app (`/cliente`) ou pelo link do portal (`/c/[token]`, `/pagar/[token]`).
- **Equipe de rua** (`/rua`): vendedores e coordenadores que preenchem fichas para lojas parceiras e recebem comissão.

## Fluxo principal

1. A loja envia a proposta (cliente, produto, valor, entrada, parcelas) e os documentos (RG/CNH, endereço, três extratos, comprovante de renda).
2. A proposta entra na fila do operador em tempo real, priorizando o cliente que espera na loja. A IA dá um parecer como sugestão.
3. O operador aprova, recusa ou pede informações. A taxa padrão é 12,99% mensal, 9,99% semanal ou 8,99% quinzenal sobre o valor aprovado em cada parcela; a entrada reduz o principal, não a base da taxa.
4. A loja conclui a venda dentro da validade. O sistema cria as parcelas e agenda os lembretes.
5. A CredMaisPay cobra por boleto e Pix pelo Asaas, único provedor financeiro. O webhook do Asaas confirma os recebimentos e dá baixa. Atrasos seguem a régua de cobrança. A ativação real depende de conta aprovada e homologação.
6. A CredMaisPay repassa à loja a entrada e a parte do principal de cada parcela paga, descontada a comissão sobre o produto (padrão 5%).

## Receita da CredMaisPay

Acréscimo das parcelas, comissão sobre o produto, e setup + mensalidade das lojas (30 dias grátis; setup em atraso por mais de 7 dias bloqueia a loja).

## Regras decididas

- **Asaas (2026-11-09)**: integrar emissão de boletos, Pix e baixa automática. Asaas também será o único provedor de repasses individuais e agrupados às lojas. Implementação preparada; a ativação e homologação reais dependem da conta aprovada e das credenciais. Não há fallback para o banco anterior.

- **Tarifas do Asaas**: são custo da CredMaisPay. Não são descontadas do repasse da loja nem acrescentadas à dívida do cliente. O cálculo usa o valor bruto recebido; a tarifa reduz o resultado da CredMaisPay.
- **Baixa manual**: o valor recebido fica entre a parcela e a parcela mais multa e juros calculados para a data do pagamento. Excedente é bloqueado; qualquer ajuste a maior é registrado fora do sistema.
- **Retenção de documentos de crédito**: 90 dias após a última alteração de uma proposta recusada ou cancelada, os registros e os arquivos são apagados automaticamente (cron de notificações, com auditoria `documents.retention_purged`). Propostas aprovadas e vendas ativas mantêm os documentos.

## Requisitos

- Dinheiro em centavos, percentuais em basis points.
- Isolamento entre lojas por RLS; documentos em bucket privado com auditoria.
- Decisão de crédito humana (aprovação automática opcional, desligada por padrão). IA e bureau são apoio, não decisores.
- Interface em português do Brasil, painéis separados por host.

## Decisões técnicas

Next.js 16 + Supabase auto-hospedado em VPS (Easypanel), imagem Docker gerada pelo GitHub Actions. Integrações: Anthropic/OpenAI (parecer), ecredpro (bureau), Resend (e-mail), Evolution API (WhatsApp), Asaas (boletos, Pix, webhook e repasses), Web Push e WebAuthn. Detalhes de execução e produção em `AGENTS.md`.

## Pendências e decisões em aberto

- Homologar e ativar boletos, Pix, baixa automática e repasses pelo Asaas. Não considerar testes simulados como emissão ou transferência real.
- Multa e juros por atraso: modelados no sistema, mas a aplicação no boleto depende do banco.
- Aprovar a conta Asaas, configurar `ASAAS_API_KEY`, `ASAAS_WEBHOOK_TOKEN` e `ASAAS_ENV` no `app.env` da VPS e homologar antes de habilitar `ASAAS_ENABLED`. Sem ativação válida, cobranças e repasses ficam indisponíveis. Instruções em `docs/integrations/asaas.md`.
- Retenção dos anexos que o cliente envia pelo app (`customer_request_attachments`) e de documentos de propostas aprovadas ou de vendas encerradas: prazo ainda não definido.
- Fila de análise carrega todas as propostas abertas (teto de 3.000) e filtra, conta e pagina na memória do servidor. Mover busca, contagens e paginação para uma RPC quando a fila aberta passar de cerca de 500.
- Cobrança: o sistema reserva o envio por venda, canal e dia antes de mandar a mensagem (`claim_collection_send`), então não repete a mesma cobrança no dia. Um canal que falhou é liberado para nova tentativa; se o provedor entregar e depois der erro, pode haver reenvio.

## Manutenção

Atualize este documento quando objetivo, escopo, papéis ou regras mudarem. Regras de trabalho do agente ficam em `AGENTS.md`.
