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
5. A CredMaisPay cobra (boleto registrado pelo operador e Pix do banco CredMaisPay); o webhook do banco dá baixa. Atrasos seguem a régua de cobrança.
6. A CredMaisPay repassa à loja a entrada e a parte do principal de cada parcela paga, descontada a comissão sobre o produto (padrão 5%).

## Receita da CredMaisPay

Acréscimo das parcelas, comissão sobre o produto, e setup + mensalidade das lojas (30 dias grátis; setup em atraso por mais de 7 dias bloqueia a loja).

## Regras decididas

- **Baixa manual**: o valor recebido fica entre a parcela e a parcela mais multa e juros calculados para a data do pagamento. Excedente é bloqueado; qualquer ajuste a maior é registrado fora do sistema.
- **Retenção de documentos de crédito**: 90 dias após a última alteração de uma proposta recusada ou cancelada, os registros e os arquivos são apagados automaticamente (cron de notificações, com auditoria `documents.retention_purged`). Propostas aprovadas e vendas ativas mantêm os documentos.

## Requisitos

- Dinheiro em centavos, percentuais em basis points.
- Isolamento entre lojas por RLS; documentos em bucket privado com auditoria.
- Decisão de crédito humana (aprovação automática opcional, desligada por padrão). IA e bureau são apoio, não decisores.
- Interface em português do Brasil, painéis separados por host.

## Decisões técnicas

Next.js 16 + Supabase auto-hospedado em VPS (Easypanel), imagem Docker gerada pelo GitHub Actions. Integrações: Anthropic/OpenAI (parecer), ecredpro (bureau), Resend (e-mail), Evolution API (WhatsApp), banco CredMaisPay (Pix, webhook, repasses), Web Push e WebAuthn. Detalhes de execução e produção em `AGENTS.md`.

## Pendências e decisões em aberto

- Emissão de boleto pela API do banco: não confirmada; o operador registra o boleto emitido.
- Multa e juros por atraso: modelados no sistema, mas a aplicação no boleto depende do banco.
- Banco CredMaisPay não está configurado em produção: faltam `CREDMAISPAY_BANK_API_KEY`, `CREDMAISPAY_BANK_ENV` e `CREDMAISPAY_BANK_WEBHOOK_SECRET` no `app.env` do VPS. Sem elas, o webhook responde 503 e Pix, baixa automática e repasses não funcionam.
- Retenção dos anexos que o cliente envia pelo app (`customer_request_attachments`) e de documentos de propostas aprovadas ou de vendas encerradas: prazo ainda não definido.
- Fila de análise carrega todas as propostas abertas (teto de 3.000) e filtra, conta e pagina na memória do servidor. Mover busca, contagens e paginação para uma RPC quando a fila aberta passar de cerca de 500.
- Cobrança: o sistema reserva o envio por venda, canal e dia antes de mandar a mensagem (`claim_collection_send`), então não repete a mesma cobrança no dia. Um canal que falhou é liberado para nova tentativa; se o provedor entregar e depois der erro, pode haver reenvio.

## Manutenção

Atualize este documento quando objetivo, escopo, papéis ou regras mudarem. Regras de trabalho do agente ficam em `AGENTS.md`.
