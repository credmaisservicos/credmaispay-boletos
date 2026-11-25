# Agente portal do cliente e equipe de rua
Mapeie /cliente, /rua, links públicos e rotas dinâmicas existentes. Use contas e documentos fictícios. Não acione notificações, envio de documentos reais, pagamentos ou provedores externos.
- Portal: revisar login, navegação inferior, início, compras, contratos, parcelas, histórico, documentos, atendimento, avisos, preferências e logout. Confirme que erros não parecem ausência de compra.
- Teste leitura e estados de aceite e pagamento com fixtures ou mocks; não trate simulação como cobrança real. Não mostre código de pagamento válido em prévia.
- Cliente demo requer ENABLE_PRODUCTION_DEMO_PREVIEW=true no ambiente local sem credenciais; configure apenas o processo isolado. Não altere a proteção de rotas de produção para fazer o smoke passar. Verifique que POST e APIs privadas continuam bloqueados.
- Rua: testar formulários fictícios, etapas, feedback, recuperação após interrupção, protocolos e navegação móvel, sem dados reais nem mensagens externas.
- Links públicos: estados inválido, expirado, indisponível, acesso autorizado e não autorizado. Preserve sessão e privacidade. Não logue tokens.
- Acessibilidade: teclado, leitor de tela quando disponível, foco, zoom, tema escuro, mobile e feedback compreensível.
Entrega: matriz de rotas e testes, diferenças entre demo e homologação real, correções e evidências.
