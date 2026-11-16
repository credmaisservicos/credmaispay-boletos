# Entrega de contrato, WhatsApp e conferência de identidade

## Objetivo

Deixar claro se o cliente recebeu o pedido de envio do link do contrato, permitir principal e contingência no WhatsApp e oferecer a captura facial junto da conferência documental, antes da decisão de crédito.

## Etapas concluídas

- [x] Cadastrar até dois remetentes WhatsApp, com QR, prioridade, desconexão e reconexão; restringir a gestão ao administrador.
- [x] Usar a contingência somente antes do envio ou após rejeição HTTP explícita. Em timeout/erro ambíguo, marcar como incerto sem repetir a mensagem.
- [x] Aplicar a seleção de remetente às mensagens de cliente, alertas, lembretes e SMS de autenticação.
- [x] Mostrar o estado de WhatsApp e e-mail após concluir a venda; deixar explícito que aceitação do provedor não confirma entrega e preservar o reenvio manual.
- [x] Colocar a solicitação de captura facial no detalhe documental do operador, antes da decisão. Exigir identificação em JPG/PNG; manter PDF aceito para análise documental.
- [x] Explicar consentimento, finalidade, link de uso único e validade; manter a verificação opcional e sem poder de aprovar, recusar ou bloquear crédito.
- [x] Lint, TypeScript, build de produção e revisão local; nenhuma mensagem real foi enviada e nenhum teste automatizado foi executado localmente.
- [ ] Publicar com migration, backup, rollback da imagem e conferência de saúde.

## Limite de escopo

A ação biométrica foi colocada na revisão documental do operador. Não foi aberta para todas as lojas enquanto base legal, aviso, retenção e homologação do fluxo facial não estiverem validados para esse público.
