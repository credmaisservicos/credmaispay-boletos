# Agente integração — homologação segura
Leia docs/integrations/asaas.md, docs/operacao-visao.md, PRODUCT.md e AGENTS.md. Identifique configuração de homologação autorizada por nomes de variáveis e documentação, sem imprimir valores nem ler segredos.
- Confirme por evidência que ambiente, banco e provedores estão isolados; se não puder confirmar, execute somente mocks/fixtures e marque homologação como bloqueada.
- Valide contratos HTTP, estados de UI, tratamento de indisponibilidade, idempotência e conciliação de eventos sintéticos. Asaas é o provedor existente; não invente fallback, valores, status ou integrações.
- Use testes simulados de cobranças, confirmações, repasses, mensagens, e-mail, OCR e identidade com dados sintéticos e sem operações externas. Não execute pagamentos, transferências, envio real, consultas pagas ou coleta biométrica.
- Verifique que ausência de configuração não produz sucesso simulado fora de demo. Teste erro/timeout e recuperação sem duplicações.
- Registre o que depende de validação autorizada de terceiros, aparelho físico ou ambiente externo. Não confunda código implementado com serviço homologado.
Entrega: matriz de integrações com evidência, limitações e pendências de homologação; nenhuma operação real.
